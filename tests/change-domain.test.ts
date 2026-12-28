import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { OWNER_ID, resetFakes, seedProduct, seedStorefront, state } from "./fakes";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: vi.fn(), delete: vi.fn() }), headers: async () => new Headers() }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (task: () => unknown) => { void task(); } }));

import { POST as domainsApi } from "../app/api/admin/domains/route";
import { GET as wordRoute } from "../app/go/[link]/route";
import { proxy } from "../proxy";
import { publicSiteUrl } from "../lib/site-domains";
import { domainState } from "../lib/domain-stage";
import { merchantSetup } from "../lib/merchant-setup";
import { recheckDomains } from "../lib/domain-provider";
import { starterSite } from "../lib/store-site";
import { STORE_ID } from "../lib/store-config";
import type { DomainRole, StoreDomain } from "../lib/domain-types";

const ORIGIN = "https://delivery.example.com", OLD = "lamphouse.com", NEW = "lampandco.com";
const OTHER = "11111111-2222-4333-8444-555555555555";
const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148";
type Health = { dns: boolean; https: boolean };
let world: Record<string, Health>;

/** Vercel and the open web, for each domain, as far as the app asks them. */
const web = async (input: Request | URL | string) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname === "api.vercel.com") {
    const name = Object.keys(world).find((host) => url.pathname.includes(host));
    if (url.pathname.endsWith("/config")) return Response.json({ misconfigured: !world[name!].dns, recommendedCNAME: [], recommendedIPv4: [{ rank: 1, value: ["76.76.21.21"] }] });
    if (name) return Response.json({ name, apexName: name, verified: true, gitBranch: null });
    return Response.json({ id: "project-test" });
  }
  const at = world[url.hostname];
  if (!at?.https) throw new TypeError("no secure connection");
  return new Response(null, { headers: at.dns ? { "x-vercel-id": "iad1::x" } : {} });
};
const api = async (body: unknown) => {
  const response = await domainsApi(new Request(`${ORIGIN}/api/admin/domains`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }));
  return { status: response.status, body: await response.json() };
};
function domain(hostname: string, role: DomainRole = "primary", extra: Partial<StoreDomain> = {}) {
  const row: StoreDomain = { id: randomUUID(), store_id: STORE_ID, storefront_id: STORE_ID, product_id: null, hostname, role, status: "active", connected_at: "2026-12-01T00:00:00Z", problem: null, verification: [], checked_at: "2026-12-01T00:00:00Z", created_at: "2026-12-01T00:00:00Z", ...extra };
  state.store_domains.push(row);
  return row;
}
function shop() {
  const product = seedProduct({ store_id: STORE_ID, storefront_id: STORE_ID, kind: "physical", slug: "mira", status: "published" });
  const site = { ...starterSite("Lamp House", "catalog"), productIds: [product.id], featuredIds: [product.id], collections: [{ id: "col-1", slug: "desk", name: "Desk lamps", description: "", productIds: [product.id] }] };
  seedStorefront({ ...site, id: STORE_ID } as never, STORE_ID);
  return product;
}
const link = (slug: string, extra = {}) => state.short_links.push({ id: `link-${slug}`, store_id: STORE_ID, slug, product_id: null, storefront_id: STORE_ID, collection_id: null, sale_id: null, on_platform: true, source: "tiktok", label: null, active: true, clicks: 0, last_clicked_at: null, created_at: "", updated_at: "", ...extra } as never);
const ask = (url: string, cookie = "") => proxy(new NextRequest(url, { headers: { host: new URL(url).host, ...(cookie ? { cookie } : {}) } }));
const to = (response: Response) => response.headers.get("location");
/** Follows a word the way a shopper's browser does, until it reaches a page. */
async function follow(url: string) {
  const seen = [url];
  for (let hop = 0; hop < 8; hop++) {
    const here = seen.at(-1)!;
    let response: Response = await ask(here);
    const inner = response.headers.get("x-middleware-rewrite");
    if (inner && new URL(inner).pathname.startsWith("/go/")) response = await wordRoute(new Request(here, { headers: { host: new URL(here).host, "user-agent": PHONE } }), { params: Promise.resolve({ link: new URL(inner).pathname.slice(4) }) });
    const next = to(response);
    if (!next) return { seen, response };
    seen.push(next);
  }
  throw new Error(`Going round in circles: ${seen.join(" → ")}`);
}

beforeEach(() => {
  resetFakes(); jar.clear(); jar.set("veilcode_owner", "owner-token");
  vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "true"); vi.stubEnv("DOMAIN_VERCEL_TOKEN", "t"); vi.stubEnv("DOMAIN_VERCEL_PROJECT_ID", "project-test"); vi.stubEnv("DOMAIN_VERCEL_TEAM_ID", "team");
  world = { [OLD]: { dns: true, https: true }, [NEW]: { dns: false, https: false } };
  vi.stubGlobal("fetch", vi.fn(web));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("changing a store's domain", () => {
  it("keeps the old domain until the new one works and the merchant switches, then moves in one step", async () => {
    shop(); domain(OLD);
    const added = await api({ action: "change", productId: `storefront:${STORE_ID}`, hostname: NEW });
    expect(added).toMatchObject({ status: 200, body: { domain: { role: "next", status: "pending", problem: "records" } } });
    const { id } = added.body.domain;
    expect(await publicSiteUrl(STORE_ID, STORE_ID)).toBe(`https://${OLD}`);
    expect(await api({ action: "switch", id, to: "domain" })).toMatchObject({ status: 409, body: { error: expect.stringContaining("hasn't moved") } });

    // Verified, but not secure yet: still not ready.
    world[NEW] = { dns: true, https: false };
    expect((await api({ action: "switch", id, to: "domain" })).body.error).toContain("isn't secure yet");
    world[NEW] = { dns: true, https: true };
    expect((await api({ action: "check", id })).body.domain).toMatchObject({ role: "next", status: "active" });
    // Ready isn't switched: shoppers on it go to the address in use.
    expect(await publicSiteUrl(STORE_ID, STORE_ID)).toBe(`https://${OLD}`);
    expect(to(await ask(`https://${NEW}/shop`))).toBe(`https://${OLD}/shop`);

    expect((await api({ action: "switch", id, to: "domain" })).status).toBe(200);
    expect(await publicSiteUrl(STORE_ID, STORE_ID)).toBe(`https://${NEW}`);
    expect(state.store_domains.map((row) => [row.hostname, row.role])).toEqual([[OLD, "previous"], [NEW, "primary"]]);
  });
  it("sends every old page to the same page, and never lets a browser remember it", async () => {
    shop(); domain(OLD, "previous"); domain(NEW);
    for (const [path, page] of [["/", "/"], ["/s/mira", "/s/mira"], ["/collections/desk?utm_source=pin", "/collections/desk?utm_source=pin"], ["/s/mira/policies/returns", "/s/mira/policies/returns"], [`/sites/${STORE_ID}/shop`, "/shop"], ["/nothing/here", "/nothing/here"]]) {
      const moved = await ask(`https://${OLD}${path}`);
      expect([moved.status, to(moved), moved.headers.get("cache-control")]).toEqual([308, `https://${NEW}${page}`, "no-store"]);
    }
    // A page or checkout that was already open carries on where it is.
    expect(to(await ask(`https://${OLD}/api/cart/checkout`))).toBeNull();
    expect((await ask(`https://${NEW}/s/mira`)).status).toBe(200);
  });
  it("counts an old short link once, and still credits a visit that began on the old domain", async () => {
    shop(); domain(OLD, "previous"); domain(NEW); link("lamp");
    const { seen } = await follow(`https://${OLD}/lamp`);
    expect(seen[1]).toBe(`https://${NEW}/lamp`);
    expect(new URL(seen.at(-1)!).origin).toBe(`https://${NEW}`);
    await vi.waitFor(() => expect(state.short_link_clicks).toHaveLength(1));

    const carried = to(await ask(`https://${OLD}/s/mira`, "pod_link=lamp.c9fdc8a4; pod_via=nora"))!;
    expect(carried).toBe(`https://${NEW}/s/mira?pod_link=lamp.c9fdc8a4&pod_via=nora`);
    const arrived = await ask(carried);
    expect(to(arrived)).toBe(`https://${NEW}/s/mira`);
    expect(arrived.headers.getSetCookie().map((value) => value.split(";")[0])).toEqual(["pod_link=lamp.c9fdc8a4", "pod_via=nora"]);
    expect(state.short_link_clicks).toHaveLength(1);
    // Anything else in those parameters is dropped.
    expect((await ask(`https://${NEW}/?pod_link=<script>`)).headers.getSetCookie()).toEqual([]);
  });
  it("can go back to the old domain, or to the PodStore address, without a loop", async () => {
    shop(); const old = domain(OLD, "previous"), now = domain(NEW); link("lamp"); world[NEW] = { dns: true, https: true };
    expect((await api({ action: "switch", id: old.id, to: "domain" })).status).toBe(200);
    expect(to(await ask(`https://${NEW}/s/mira`))).toBe(`https://${OLD}/s/mira`);
    expect((await ask(`https://${OLD}/s/mira`)).status).toBe(200);

    expect((await api({ action: "switch", id: old.id, to: "podstore" })).status).toBe(200);
    expect(await publicSiteUrl(STORE_ID, STORE_ID)).toBe(`${ORIGIN}/sites/${STORE_ID}`);
    for (const host of [OLD, NEW]) {
      const moved = await ask(`https://${host}/s/mira`);
      expect([moved.status, to(moved)]).toEqual([307, `${ORIGIN}/sites/${STORE_ID}/s/mira`]);
    }
    expect(state.store_domains.every((row) => row.role === "previous")).toBe(true);
    // A word that is only this store's on its own domain keeps its click and its credit.
    state.short_links[0].on_platform = false;
    const { seen } = await follow(`https://${NEW}/lamp`);
    expect(seen.some((url) => url.includes("pod_link=lamp.c9fdc8a4"))).toBe(true);
    await vi.waitFor(() => expect(state.short_link_clicks).toHaveLength(1));
    expect(now.role).toBe("previous");
  });
  it("moves a single-product store too", async () => {
    const product = seedProduct({ store_id: STORE_ID, kind: "physical", slug: "solo", status: "published", storefront_id: null });
    const own = { storefront_id: null, product_id: product.id };
    domain(OLD, "previous", own); const now = domain(NEW, "primary", own);
    expect(to(await ask(`https://${OLD}/policies/returns?x=1`))).toBe(`https://${NEW}/policies/returns?x=1`);
    expect(to(await ask(`https://${OLD}/s/solo`))).toBe(`https://${NEW}/`);
    world[NEW] = { dns: true, https: true };
    expect((await api({ action: "switch", id: now.id, to: "podstore" })).status).toBe(200);
    expect(to(await ask(`https://${OLD}/`))).toBe(`${ORIGIN}/s/solo`);
    expect(to(await ask(`https://${OLD}/policies/returns`))).toBe(`${ORIGIN}/s/solo/policies/returns`);
  });
  it("refuses another merchant's domain and store, and a second change at once", async () => {
    shop(); domain(OLD);
    state.stores.push({ ...state.stores[0], id: OTHER, owner_user_id: "223b175d-2a62-4af7-9bcc-6747c9f29d42", name: "Theirs" });
    const theirs = domain("theirs.com", "previous", { store_id: OTHER, storefront_id: OTHER });
    for (const body of [{ action: "switch", id: theirs.id, to: "domain" }, { action: "switch", id: theirs.id, to: "podstore" }, { action: "effects", id: theirs.id }, { action: "change", productId: `storefront:${OTHER}`, hostname: NEW }])
      expect((await api(body)).status).toBe(404);
    expect(theirs.role).toBe("previous");
    expect((await api({ action: "change", productId: `storefront:${STORE_ID}`, hostname: "theirs.com" })).status).toBe(409);
    expect((await api({ action: "change", productId: `storefront:${STORE_ID}`, hostname: NEW })).status).toBe(200);
    world["third.com"] = { dns: true, https: true };
    expect((await api({ action: "change", productId: `storefront:${STORE_ID}`, hostname: "third.com" })).status).toBe(409);
    expect(OWNER_ID).toBeTruthy();
  });
  it("lists only what this store has, and what is left for the merchant", async () => {
    shop(); const now = domain(OLD);
    expect((await api({ action: "effects", id: now.id })).body).toMatchObject({ hostname: OLD, effects: [{ key: "bags" }] });
    link("lamp"); link("desk", { collection_id: "col-1" });
    state.search_console_sites.push({ store_id: STORE_ID, place: STORE_ID, website: `https://${OLD}`, code: "x", confirmed_at: "2026-12-02T00:00:00Z" } as never);
    state.email_senders.push({ id: randomUUID(), store_id: STORE_ID, storefront_id: STORE_ID, domain_id: now.id, domain: `mail.${OLD}`, from_local: "hello", from_name: "Lamp", status: "verified" } as never);
    const { effects } = (await api({ action: "effects", id: now.id })).body as { effects: { key: string; title: string; after?: boolean }[] };
    expect(effects.map((e) => [e.key, !!e.after])).toEqual([["links", false], ["console", true], ["sender", true], ["bags", false]]);
    expect(effects[0].title).toBe("2 short links");
    expect(effects[2].title).toContain(`hello@mail.${OLD}`);
  });
});

describe("a domain's real state", () => {
  const stale = { checked_at: "2026-12-01T00:00:00Z" };
  it("isn't taken away over one failed secure connection, but is once shoppers can't reach it", async () => {
    shop(); const now = domain(OLD);
    world[OLD] = { dns: true, https: false };
    expect((await api({ action: "check", id: now.id })).body.domain).toMatchObject({ status: "active", problem: "https" });
    expect((await api({ action: "check", id: now.id })).body.domain).toMatchObject({ status: "pending", problem: "https" });
    world[OLD] = { dns: true, https: true };
    expect((await api({ action: "check", id: now.id })).body.domain).toMatchObject({ status: "active", problem: null });
    world[OLD] = { dns: false, https: false };
    expect((await api({ action: "check", id: now.id })).body.domain).toMatchObject({ status: "pending", problem: "records" });
    expect(domainState([{ ...state.store_domains[0], dns: false, bought: false }])?.current).toMatchObject({ stage: "broken", wrong: "It no longer points at PodStore." });
  });
  it("is noticed without the merchant asking", async () => {
    shop(); domain(OLD, "primary", stale); world[OLD] = { dns: false, https: false };
    expect(await recheckDomains()).toEqual({ checked: 1 });
    expect(state.store_domains[0].status).toBe("pending");
    expect(await recheckDomains()).toEqual({ checked: 0 });
  });
  it("shows in the setup guide: none, connected, or what to fix", async () => {
    shop();
    expect((await merchantSetup(STORE_ID)).domains).toEqual({});
    const now = domain(OLD);
    expect((await merchantSetup(STORE_ID)).domains[STORE_ID]).toMatchObject({ current: { hostname: OLD, stage: "connected" }, change: null });
    domain(NEW, "next", { status: "pending", connected_at: null, problem: "records" });
    expect((await merchantSetup(STORE_ID)).domains[STORE_ID]).toMatchObject({ current: { stage: "connected" }, change: { hostname: NEW, stage: "dns" } });
    now.status = "pending"; now.problem = "records";
    expect((await merchantSetup(STORE_ID)).domains[STORE_ID].current).toMatchObject({ stage: "broken", next: expect.stringContaining("Put its DNS records back") });
  });
});
