import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { resetFakes, seedProduct, seedStorefront, state } from "./fakes";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: vi.fn(), delete: vi.fn() }) }));
// Outside a real request, run `after` work straight away so its effects can be checked.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (task: () => unknown) => { void task(); } }));

import { GET as linkRoute } from "../app/[link]/route";
import { POST as linksApi } from "../app/api/admin/links/route";
import { POST as checkoutRoute } from "../app/api/checkout/route";
import { creditedLink, linkAddresses, linkFromCookie, linkStats, normalizeSlug, slugProblem, suggestSlugs, tagCheckoutLink, trackedUrl, clickContext } from "../lib/short-links";
import { GET as wordRoute } from "../app/go/[link]/route";
import { GET as viaRoute } from "../app/via/[code]/route";
import { proxy } from "../proxy";
import { createAffiliate } from "../lib/affiliates";
import { HttpError } from "../lib/http";
import { linksProblem } from "../lib/links-problem";
import { publicSiteUrl } from "../lib/site-domains";
import { starterSite } from "../lib/store-site";
import { STORE_ID } from "../lib/store-config";
import type { ShortLink } from "../lib/database.types";

const ORIGIN = "https://delivery.example.com";
const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_33.1.0";
const visit = (slug: string, agent = PHONE) => linkRoute(new Request(`${ORIGIN}/${slug}`, { headers: { "user-agent": agent, "x-vercel-ip-country": "us" } }), { params: Promise.resolve({ link: slug }) });
const api = (body: unknown) => linksApi(new Request(`${ORIGIN}/api/admin/links`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }));
function seedLink(overrides: Partial<ShortLink> = {}) {
  const link = { id: randomUUID(), store_id: state.stores[0]?.id ?? "c9fdc8a4-3d95-4d43-97f2-b650386179d2", slug: "lamp", product_id: null, storefront_id: null, collection_id: null, on_platform: true, source: "tiktok", label: null, active: true, clicks: 0, last_clicked_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...overrides };
  state.short_links.push(link);
  return link as ShortLink;
}

beforeEach(() => { resetFakes(); jar.clear(); vi.spyOn(console, "error").mockImplementation(() => {}); });

describe("slug rules", () => {
  it("turns names into typeable slugs", () => {
    expect(normalizeSlug("  Mira Desk Lamp!! ")).toBe("mira-desk-lamp");
    expect(normalizeSlug("Café Crème")).toBe("cafe-creme");
    expect(slugProblem("lamp")).toBeNull();
    expect(slugProblem("a")).toMatch(/at least 2/);
    expect(slugProblem("admin")).toMatch(/already used by the site/);
    expect(slugProblem("Lamp")).toMatch(/lowercase/);
  });
  it("suggests short words first, skipping ones already taken", () => {
    expect(suggestSlugs("The Mira Desk Lamp")).toEqual(["mira", "miradesk", "mira-desk"]);
    expect(suggestSlugs("Mira", new Set(["mira"]))).toEqual(["mira2", "mira3", "mira4"]);
  });
  it("keeps every page PodStore has out of reach of a link", () => {
    const pages = readdirSync("app", { withFileTypes: true }).filter((entry) => entry.isDirectory() && /^[a-z]/.test(entry.name)).map((entry) => entry.name);
    expect(pages.length).toBeGreaterThan(15);
    for (const page of [...pages, "sites", "gift-card", "order", "collections", "pages"]) expect(slugProblem(page) ?? `${page} is free`).toMatch(/already used|at least 2/);
  });
  it("reads the link cookie safely", async () => {
    expect(linkFromCookie("pod_link=lamp.c9fdc8a4")).toBe("lamp.c9fdc8a4");
    const product = seedProduct(), place = { storeId: STORE_ID, storefrontId: null }; seedLink({ product_id: product.id });
    expect(await creditedLink("lamp", place)).toBe("lamp");
    expect(await creditedLink("lamp.c9fdc8a4", place)).toBe("lamp");
    expect(await creditedLink("lamp.00000000", place)).toBeNull();
    expect(linkFromCookie("a=1; pod_link=lamp; b=2")).toBe("lamp");
    expect(linkFromCookie("pod_link=<script>")).toBeNull();
    expect(linkFromCookie(null)).toBeNull();
  });
  it("adds where the visit came from", () => {
    expect(trackedUrl({ slug: "lamp", source: "tiktok" }, "https://shop.com/s/mira").href).toBe("https://shop.com/s/mira?utm_source=tiktok&utm_medium=social&utm_campaign=short-link&utm_content=lamp");
  });
  it("tells people from bots and in-app browsers", () => {
    expect(clickContext(new Headers({ "user-agent": PHONE, "x-vercel-ip-country": "us" }))).toEqual({ country: "US", device: "mobile", inApp: "tiktok", bot: false });
    expect(clickContext(new Headers({ "user-agent": "facebookexternalhit/1.1" })).bot).toBe(true);
  });
});

describe("visiting a short link", () => {
  it("redirects to the product, sets the link cookie and counts the click", async () => {
    const product = seedProduct({ kind: "physical", slug: "mira", status: "published" });
    const link = seedLink({ product_id: product.id });
    const response = await visit("Lamp");
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(`${ORIGIN}/s/mira?utm_source=tiktok&utm_medium=social&utm_campaign=short-link&utm_content=lamp`);
    expect(response.headers.get("set-cookie")).toMatch(/pod_link=lamp\.c9fdc8a4;.*HttpOnly/i);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await vi.waitFor(() => expect(state.short_link_clicks).toHaveLength(1));
    expect(state.short_link_clicks[0]).toMatchObject({ link_id: link.id, country: "US", device: "mobile", in_app: "tiktok" });
    expect(state.short_links[0].clicks).toBe(1);
  });
  it("shows a plain page for an unknown word, opens the store for a paused link, and doesn't count bots", async () => {
    seedLink({ slug: "paused", active: false });
    seedLink({ slug: "live" });
    const unknown = await visit("nothing-here");
    expect(unknown.status).toBe(404);
    expect(await unknown.text()).toContain("Link not found");
    const paused = await visit("paused");
    expect(paused.headers.get("location")).toBe(`${ORIGIN}/shops/${STORE_ID}`);
    expect(paused.headers.get("set-cookie")).toBeNull();
    await visit("live", "facebookexternalhit/1.1");
    expect(state.short_link_clicks).toHaveLength(0);
  });
  it("gives files and odd paths a plain 404", async () => {
    expect((await visit("apple-touch-icon.png")).status).toBe(404);
    expect((await visit("a".repeat(40))).status).toBe(404);
  });
});

describe("managing links", () => {
  it("creates a link for the owner and refuses duplicates and reserved words", async () => {
    jar.set("veilcode_owner", "owner-token");
    const product = seedProduct();
    const response = await api({ action: "create", slug: "Kick Off", productId: product.id, source: "tiktok", label: "Video 1" });
    expect(response.status).toBe(200);
    expect(state.short_links[0]).toMatchObject({ slug: "kick-off", product_id: product.id, label: "Video 1" });
    expect((await api({ action: "create", slug: "kick-off", productId: "home" })).status).toBe(409);
    expect((await api({ action: "create", slug: "admin", productId: "home" })).status).toBe(400);
    expect((await api({ action: "create", slug: "ok", productId: "not-a-product" })).status).toBe(400);
  });
  it("pauses, re-points and deletes", async () => {
    jar.set("veilcode_owner", "owner-token");
    const product = seedProduct();
    const link = seedLink();
    expect((await api({ action: "update", id: link.id, active: false })).status).toBe(200);
    expect(state.short_links[0].active).toBe(false);
    expect((await api({ action: "update", id: link.id, productId: product.id })).status).toBe(200);
    expect(state.short_links[0]).toMatchObject({ product_id: product.id, slug: "lamp" });
    expect((await api({ action: "delete", id: link.id })).status).toBe(200);
    expect(state.short_links).toHaveLength(0);
  });
  it("needs the owner", async () => {
    expect((await api({ action: "create", slug: "lamp", productId: "home" })).status).toBe(401);
  });
});

describe("crediting sales", () => {
  it("tags the checkout started after a link visit, and counts its order", async () => {
    const product = seedProduct();
    const link = seedLink({ product_id: product.id });
    const checkoutId = randomUUID();
    const response = await checkoutRoute(new Request(`${ORIGIN}/api/checkout`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN, cookie: "pod_link=lamp" }, body: JSON.stringify({ productId: product.id, checkoutId }) }));
    expect(response.status).toBe(200);
    expect(state.checkouts[0].link_slug).toBe("lamp");
    state.checkouts[0].stripe_session_id = "cs_link";
    state.orders.push({ stripe_session_id: "cs_link", store_id: state.checkouts[0].store_id, amount_total: 2900, currency: "usd" } as never);
    const stats = await linkStats([link]);
    expect(stats.get("lamp")).toMatchObject({ orders: 1, revenue: 2900, currency: "usd" });
  });
  it("leaves checkouts without a link untouched", async () => {
    const product = seedProduct();
    await checkoutRoute(new Request(`${ORIGIN}/api/checkout`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN }, body: JSON.stringify({ productId: product.id, checkoutId: randomUUID() }) }));
    expect(state.checkouts[0]).not.toHaveProperty("link_slug");
  });
});

describe("on a store's own domain", () => {
  const OTHER = "11111111-2222-4333-8444-555555555555";
  /** A published storefront with one product and one collection, and its own domain. */
  function shop(hostname: string | null, storeId = STORE_ID, id: string = STORE_ID) {
    const product = seedProduct({ store_id: storeId, storefront_id: id, kind: "physical", slug: `mira-${id.slice(0, 4)}`, status: "published" });
    const site = { ...starterSite("Lamp House", "catalog"), productIds: [product.id], featuredIds: [product.id], collections: [{ id: "col-1", slug: "desk", name: "Desk lamps", description: "", productIds: [product.id] }] };
    const row = seedStorefront({ ...site, id } as never, storeId);
    if (hostname) state.store_domains.push({ id: randomUUID(), store_id: storeId, storefront_id: id, product_id: null, hostname, status: "active", verification: [], checked_at: null, created_at: new Date().toISOString() });
    return { product, row };
  }
  /** What a shopper's browser gets: the proxy first, then the route it sends the request to. */
  async function type(url: string) {
    const response = await proxy(new NextRequest(url, { headers: { host: new URL(url).host } }));
    const next = new URL(response.headers.get("x-middleware-rewrite") ?? url), req = new Request(url, { headers: { host: new URL(url).host, "user-agent": PHONE } });
    if (next.pathname.startsWith("/go/")) return wordRoute(req, { params: Promise.resolve({ link: next.pathname.slice(4) }) });
    if (next.pathname.startsWith("/via/")) return viaRoute(req, { params: Promise.resolve({ code: next.pathname.slice(5) }) });
    return response;
  }
  const to = (response: Response) => { const url = new URL(response.headers.get("location")!); return url.origin + url.pathname; };
  beforeEach(() => { vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "true"); });

  it("opens a storefront, a collection and a product, and gives each its own address", async () => {
    const { product } = shop("lamphouse.com");
    const links = [seedLink({ slug: "all", storefront_id: STORE_ID }), seedLink({ slug: "desk", storefront_id: STORE_ID, collection_id: "col-1" }), seedLink({ slug: "mira", product_id: product.id })];
    expect(to(await type("https://lamphouse.com/all"))).toBe("https://lamphouse.com/");
    expect(to(await type("https://lamphouse.com/Desk"))).toBe("https://lamphouse.com/collections/desk");
    const visit = await type("https://lamphouse.com/mira");
    expect(to(visit)).toBe(`https://lamphouse.com/s/${product.slug}`);
    expect(visit.headers.get("set-cookie")).toMatch(/^pod_link=mira\.c9fdc8a4;/);
    await vi.waitFor(() => expect(state.short_link_clicks).toHaveLength(3));
    const where = await linkAddresses(STORE_ID);
    expect(links.map(where.address)).toEqual(["https://lamphouse.com/all", "https://lamphouse.com/desk", "https://lamphouse.com/mira"]);
  });
  it("hands an old PodStore link over to the store's domain, counting it once", async () => {
    const { product } = shop("lamphouse.com");
    seedLink({ slug: "mira", product_id: product.id });
    const first = await visit("mira");
    expect(first.headers.get("location")).toBe("https://lamphouse.com/mira");
    expect(state.short_link_clicks).toHaveLength(0);
    await type("https://lamphouse.com/mira");
    await vi.waitFor(() => expect(state.short_link_clicks).toHaveLength(1));
  });
  it("opens the store for paused and mistyped links, and keeps its own pages", async () => {
    const { product } = shop("lamphouse.com");
    seedLink({ slug: "mira", product_id: product.id, active: false });
    for (const word of ["mira", "miraa", "pricing"]) {
      const response = await type(`https://lamphouse.com/${word}`);
      expect(response.headers.get("location")).toMatch(/^https:\/\/lamphouse\.com\/(sites\/.*)?$/);
      expect(response.headers.get("set-cookie")).toBeNull();
    }
    expect(to(await visit("mira"))).toBe("https://lamphouse.com/");
    // The store's own pages answer themselves; files and deeper paths stay "not found".
    expect((await type("https://lamphouse.com/shop")).headers.get("x-middleware-rewrite")).toBe(`https://lamphouse.com/shops/${STORE_ID}/shop`);
    expect((await type("https://lamphouse.com/wp-login.php")).status).toBe(404);
    expect(state.short_link_clicks).toHaveLength(0);
  });
  it("lets two merchants use one word on their own domains, and refuses it without one", async () => {
    jar.set("veilcode_owner", "owner-token");
    shop("theirs.com", OTHER, OTHER);
    seedLink({ slug: "sale", store_id: OTHER, storefront_id: OTHER });
    const mine = shop(null);
    const refused = await api({ action: "create", slug: "sale", destination: `storefront:${STORE_ID}` });
    expect(refused.status).toBe(409);
    expect((await refused.json()).error).toMatch(/connect your own web address/);
    state.store_domains.push({ id: randomUUID(), store_id: STORE_ID, storefront_id: STORE_ID, product_id: null, hostname: "lamphouse.com", status: "active", verification: [], checked_at: null, created_at: new Date().toISOString() });
    expect((await api({ action: "create", slug: "sale", destination: `product:${mine.product.id}` })).status).toBe(200);
    expect(state.short_links[1]).toMatchObject({ slug: "sale", store_id: STORE_ID, on_platform: false });
    expect((await api({ action: "create", slug: "sale", destination: `storefront:${STORE_ID}` })).status).toBe(409);
    expect(to(await type("https://lamphouse.com/sale"))).toBe(`https://lamphouse.com/s/${mine.product.slug}`);
    expect(to(await type("https://theirs.com/sale"))).toBe("https://theirs.com/");
    // PodStore's address stays with whoever had it first, and the page says so if my domain goes away.
    expect((await visit("sale")).headers.get("location")).toBe("https://theirs.com/sale");
    state.store_domains = state.store_domains.filter((row) => row.store_id === OTHER);
    expect((await linkAddresses(STORE_ID)).address(state.short_links[1] as never)).toBeNull();
  });
  it("only points links at this workspace's own pages", async () => {
    jar.set("veilcode_owner", "owner-token");
    shop(null); const theirs = shop(null, OTHER, OTHER);
    for (const destination of [`storefront:${OTHER}`, `collection:${OTHER}:col-1`, `product:${theirs.product.id}`, `collection:${STORE_ID}:nope`, "sale:1"])
      expect((await api({ action: "create", slug: "sneaky", destination })).status).toBe(400);
    expect((await api({ action: "create", slug: "desk", destination: `collection:${STORE_ID}:col-1` })).status).toBe(200);
  });
  it("falls back to the storefront, then the main store, when something goes away", async () => {
    const { product, row } = shop(null);
    seedLink({ slug: "mira", product_id: product.id });
    seedLink({ slug: "gone", storefront_id: STORE_ID, collection_id: "deleted" });
    product.status = "draft";
    expect(to(await visit("mira"))).toBe(await publicSiteUrl(STORE_ID, STORE_ID));
    expect(to(await visit("gone"))).toBe(await publicSiteUrl(STORE_ID, STORE_ID));
    row.site_published = null; state.storefronts[0].site_published = null;
    expect(to(await visit("mira"))).toBe(`${ORIGIN}/shops/${STORE_ID}`);
  });
  it("sends affiliate links to the store's own domain and never to another merchant's", async () => {
    shop("lamphouse.com"); shop("theirs.com", OTHER, OTHER);
    state.affiliates.push({ id: randomUUID(), store_id: STORE_ID, code: "maya", active: true, product_id: null, storefront_id: STORE_ID } as never);
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "affiliates" });
    for (const response of [await viaRoute(new Request(`${ORIGIN}/via/maya`), { params: Promise.resolve({ code: "maya" }) }), await type("https://lamphouse.com/via/maya")]) expect(to(response)).toBe("https://lamphouse.com/");
    expect(to(await type("https://theirs.com/via/maya"))).toBe("https://theirs.com/");
    expect(to(await type("https://lamphouse.com/via/mayaa"))).toBe("https://lamphouse.com/");
    expect((await viaRoute(new Request(`${ORIGIN}/via/mayaa`), { params: Promise.resolve({ code: "mayaa" }) })).status).toBe(404);
  });
  it("still lists links and choices when a product's storefront was deleted", async () => {
    shop("lamphouse.com");
    const gone = seedStorefront({ ...starterSite("Gone", "catalog") }, STORE_ID);
    const orphan = seedProduct({ name: "Old serum" }), kept = seedProduct({ name: "Lamp" });
    orphan.storefront_id = gone.id; orphan.status = "draft"; gone.deleted_at = new Date().toISOString();
    const link = seedLink({ slug: "serum", product_id: orphan.id });
    const where = await linkAddresses(STORE_ID);
    expect(where.address(link)).toMatch(/\/serum$/);
    expect(where.choices.find((choice) => choice.value === `product:${orphan.id}`)).toMatchObject({ hidden: true });
    expect(where.choices.find((choice) => choice.value === `product:${kept.id}`)?.hidden).toBeUndefined();
    await expect(publicSiteUrl(STORE_ID, gone.id)).rejects.toMatchObject({ status: 404 });
  });
  it("opens a creator's link on the collection it was made for, and its storefront once that's gone", async () => {
    const { row: front } = shop("lamphouse.com");
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "affiliates" });
    const made = await createAffiliate({ name: "Nora Bell", code: "nora", commissionPercent: 10, destination: `collection:${STORE_ID}:col-1` }, STORE_ID);
    expect(made).toMatchObject({ storefront_id: STORE_ID, collection_id: "col-1", product_id: null });
    expect(to(await type("https://lamphouse.com/via/nora"))).toBe("https://lamphouse.com/collections/desk");
    front.site_published = { ...front.site_published!, collections: [] };
    expect(to(await type("https://lamphouse.com/via/nora"))).toBe("https://lamphouse.com/");
    await expect(createAffiliate({ name: "Other", code: "other", commissionPercent: 10, destination: `collection:${randomUUID()}:col-1` }, STORE_ID)).rejects.toMatchObject({ status: 400 });
  });
  it("says what really stopped the page, and blames the database only when it is the database", () => {
    expect(linksProblem(new HttpError(404, "Storefront not found.")).title).toContain("deleted");
    expect(linksProblem(new HttpError(404, "Storefront not found.")).detail).not.toMatch(/database/i);
    expect(linksProblem(new Error("Could not load short links", { cause: { code: "42703" } })).title).toContain("database update");
    expect(linksProblem(new Error("Could not load short links", { cause: { code: "57014" } })).detail).not.toMatch(/update/i);
    expect(linksProblem(new TypeError("boom")).detail).toContain("doesn't recognise");
  });
  it("credits a bag's checkout to the link it came through, once", async () => {
    const id = randomUUID(), product = seedProduct();
    seedLink({ slug: "sale", product_id: product.id }); seedLink({ product_id: product.id });
    state.checkouts.push({ id, store_id: STORE_ID } as never);
    await tagCheckoutLink(id, STORE_ID, null, "pod_link=sale.11111111");
    expect(state.checkouts[0].link_slug ?? null).toBeNull();
    await tagCheckoutLink(id, STORE_ID, null, "pod_link=sale.c9fdc8a4");
    await tagCheckoutLink(id, STORE_ID, null, "pod_link=lamp");
    expect(state.checkouts[0].link_slug).toBe("sale");
  });
  it("credits a link only in the store it opens, not in the merchant's other ones", async () => {
    const OTHER = randomUUID(), here = { storeId: STORE_ID, storefrontId: STORE_ID }, there = { storeId: STORE_ID, storefrontId: OTHER }, outside = { storeId: STORE_ID, storefrontId: null };
    const { product } = shop(null), second = shop(null, STORE_ID, OTHER), alone = seedProduct({ slug: "alone" });
    seedLink({ slug: "front", storefront_id: STORE_ID }); seedLink({ slug: "desk", storefront_id: STORE_ID, collection_id: "col-1" }); seedLink({ slug: "mira", product_id: product.id });
    seedLink({ slug: "other", product_id: second.product.id }); seedLink({ slug: "alone", product_id: alone.id });
    const credit = async (slug: string) => Promise.all([here, there, outside].map((place) => creditedLink(`${slug}.c9fdc8a4`, place)));
    for (const slug of ["front", "desk", "mira"]) expect(await credit(slug)).toEqual([slug, null, null]);
    expect(await credit("other")).toEqual([null, "other", null]);
    expect(await credit("alone")).toEqual([null, null, "alone"]);
    expect(await credit("deleted")).toEqual([null, null, null]);
    // The bag follows the same rule.
    const id = randomUUID(); state.checkouts.push({ id, store_id: STORE_ID } as never);
    await tagCheckoutLink(id, STORE_ID, OTHER, "pod_link=mira.c9fdc8a4"); expect(state.checkouts[0].link_slug ?? null).toBeNull();
    await tagCheckoutLink(id, STORE_ID, STORE_ID, "pod_link=mira.c9fdc8a4"); expect(state.checkouts[0].link_slug).toBe("mira");
  });
  it("credits the main store with a link that opens it because its product isn't on sale", async () => {
    shop(null); const draft = seedProduct({ slug: "draft", status: "draft" }); seedLink({ slug: "draft", product_id: draft.id }); seedLink({ slug: "home" });
    for (const slug of ["draft", "home"]) {
      expect(await creditedLink(slug, { storeId: STORE_ID, storefrontId: STORE_ID })).toBe(slug);
      expect(await creditedLink(slug, { storeId: STORE_ID, storefrontId: null })).toBeNull();
    }
  });
});
