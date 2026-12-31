import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { resetFakes, seedProduct, seedStorefront, state } from "./fakes";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: vi.fn(), delete: vi.fn() }), headers: async () => new Headers() }));
const owner = vi.hoisted(() => ({ user: null as { id: string } | null, storeId: "" }));
vi.mock("../lib/auth", async (original) => ({ ...(await original<typeof import("../lib/auth")>()), ownerUser: async () => owner.user }));
vi.mock("../lib/workspace", async (original) => ({ ...(await original<typeof import("../lib/workspace")>()), workspaceForUser: async () => ({ storeId: owner.storeId }) }));

import { POST } from "../app/api/visit/route";
import { OWNER_COOKIE } from "../lib/auth";
import { isOwnDevice, OWN_PARAM, ownDeviceCookie, ownDeviceFromLink, ownVisitLink } from "../lib/own-visits";
import { STORE_ID } from "../lib/store-config";
import { gated } from "../lib/tiktok-pixel";
import { choiceFrom, isBot, mayRemember, mustAsk, ownVisitCookie, siteKey, visitorCookies } from "../lib/visitor";
import { rememberCheckout } from "../lib/visits";
import { proxy } from "../proxy";

const ORIGIN = "https://delivery.example.com";
const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari/604.1";
const OTHER = randomUUID();
let place: { storeId: string; storefrontId: string | null };
const request = (headers: Record<string, string> = {}, body?: unknown) => new Request(`${ORIGIN}/api/visit`, {
  method: "POST", headers: { origin: ORIGIN, host: "delivery.example.com", "content-type": "application/json", "user-agent": PHONE, "x-vercel-ip-country": "US", ...headers }, body: JSON.stringify(body ?? {}),
});
const send = (headers: Record<string, string> = {}, body: Record<string, unknown> = {}) =>
  POST(request(headers, { visit: randomUUID(), ...place, viewed: ["lamp"], added: [], ...body }));

beforeEach(() => {
  resetFakes(); owner.user = null; owner.storeId = STORE_ID;
  vi.spyOn(console, "error").mockImplementation(() => {});
  place = { storeId: STORE_ID, storefrontId: seedStorefront().id };
});

describe("who is asked first", () => {
  it("asks in the UK, the EU, the rest of the EEA, and wherever the country isn't known", () => {
    for (const code of ["GB", "fr", "DE", "NO", "IS", null, "", "XX"]) expect(mustAsk(code)).toBe(true);
    for (const code of ["US", "CA", "NG", "AU"]) expect(mustAsk(code)).toBe(false);
    expect([mayRemember(null, true), mayRemember("yes", true), mayRemember(null, false), mayRemember("no", false)]).toEqual([false, true, true, false]);
  });
  it("keeps each store's answer apart, and still honours the older opt-out", () => {
    const [a, b] = [siteKey(place), siteKey({ storeId: OTHER, storefrontId: null })];
    const header = `${visitorCookies(a).choice}=yes`;
    expect(choiceFrom(header, a)).toBe("yes");
    expect(choiceFrom(header, b)).toBeNull();
    expect(choiceFrom("st_ads_optout=1", b)).toBe("no");
  });
  it("tells crawlers and link previews from people", () => {
    for (const agent of [null, "Googlebot/2.1", "facebookexternalhit/1.1", "WhatsApp/2.23", "Slackbot-LinkExpanding 1.0", "Mozilla/5.0 HeadlessChrome/120", "curl/8"]) expect(isBot(agent)).toBe(true);
    expect(isBot(PHONE)).toBe(false);
    // TikTok's and Instagram's in-app browsers are shoppers.
    expect(isBot(`${PHONE} musical_ly_33.1.0`)).toBe(false);
    expect(isBot(`${PHONE} Instagram 300.0`)).toBe(false);
  });
});

describe("counting a visit", () => {
  it("records the visit with its source and nothing about the person", async () => {
    const key = siteKey(place), arrival = { source: "tiktok", medium: "bio", campaign: null, content: null, referrer: null, click: null, at: new Date().toISOString() };
    expect((await send({ cookie: `${visitorCookies(key).arrival}=${encodeURIComponent(JSON.stringify(arrival))}`, "x-forwarded-for": "203.0.113.7" })).status).toBe(204);
    expect(state.visitCalls).toHaveLength(1);
    expect(state.visitCalls[0]).toMatchObject({ name: "record_visit", args: { p_store: STORE_ID, p_storefront: place.storefrontId, p_source: "tiktok", p_viewed: ["lamp"] } });
    expect(Object.keys(state.visitCalls[0].args).sort()).toEqual(["p_added", "p_source", "p_store", "p_storefront", "p_viewed", "p_visit"]);
    expect(JSON.stringify(state.visitCalls)).not.toContain("203.0.113.7");
  });
  it("doesn't take another store's arrival for this one", async () => {
    const arrival = { source: "tiktok", medium: null, campaign: null, content: null, referrer: null, click: null, at: new Date().toISOString() };
    const value = encodeURIComponent(JSON.stringify(arrival));
    await send({ cookie: `${visitorCookies(siteKey({ storeId: OTHER, storefrontId: null })).arrival}=${value}; pod_arrival=${value}` });
    expect(state.visitCalls[0].args.p_source).toBe("direct");
  });
  it("credits a remembered short link only in the store it opens", async () => {
    const mira = seedProduct({ slug: "mira" });
    state.short_links.push({ id: "l1", store_id: STORE_ID, slug: "mira", product_id: mira.id, storefront_id: null, collection_id: null, on_platform: true, source: "tiktok", active: true, clicks: 0 } as never);
    await send({ cookie: "pod_link=mira.c9fdc8a4" });
    await send({ cookie: "pod_link=mira.c9fdc8a4" }, { storefrontId: null });
    expect(state.visitCalls.map((call) => call.args.p_source)).toEqual(["direct", "short_link"]);
  });
  it("records no id for a UK or EU visitor until they agree, only one plain arrival", async () => {
    const choice = visitorCookies(siteKey(place)).choice;
    await send({ "x-vercel-ip-country": "GB" });
    await send({ "x-vercel-ip-country": "GB", cookie: `${choice}=no` });
    expect(state.visitCalls).toEqual([]);
    await send({ "x-vercel-ip-country": "GB" }, { plain: true });
    expect(state.visitCalls).toEqual([{ name: "record_plain_arrival", args: { p_store: STORE_ID, p_storefront: place.storefrontId } }]);
    await send({ "x-vercel-ip-country": "GB", cookie: `${choice}=yes` });
    expect(state.visitCalls[1].name).toBe("record_visit");
  });
  it("stops after a no anywhere, and never counts bots", async () => {
    await send({ cookie: `${visitorCookies(siteKey(place)).choice}=no` });
    await send({ "user-agent": "Googlebot/2.1" });
    await send({}, { plain: true });
    expect(state.visitCalls).toEqual([]);
  });
  it("refuses a malformed visit", async () => {
    expect((await send({}, { visit: "me" })).status).toBe(400);
    expect((await send({}, { storeId: "x" })).status).toBe(400);
    expect(state.visitCalls).toEqual([]);
  });
  it("leaves out the merchant's own visits, but not another merchant's", async () => {
    owner.user = { id: "u1" };
    const own = await send({ cookie: `${OWNER_COOKIE}=token` });
    expect(state.visitCalls).toEqual([]);
    expect(own.headers.get("set-cookie")).toContain(ownVisitCookie(STORE_ID));
    owner.storeId = OTHER;
    await send({ cookie: `${OWNER_COOKIE}=token` });
    expect(state.visitCalls).toHaveLength(1);
  });
});

describe("the merchant's own device", () => {
  it("is marked by a genuine link from the dashboard, for that store only", async () => {
    const link = ownVisitLink(STORE_ID), marker = ownDeviceFromLink(link, true)!;
    expect(isOwnDevice(`${marker.name}=${marker.value}`, STORE_ID)).toBe(true);
    expect(isOwnDevice(`${ownVisitCookie(OTHER)}=${marker.value}`, OTHER)).toBe(false);
    // A link's note isn't a marker, a marker isn't a link's note, and neither can be altered.
    expect(isOwnDevice(`${marker.name}=${link}`, STORE_ID)).toBe(false);
    expect(ownDeviceFromLink(marker.value, true)).toBeNull();
    expect(ownDeviceFromLink(link.replace(STORE_ID, OTHER), true)).toBeNull();
    const response = await proxy(new NextRequest(`${ORIGIN}/collections/all?a=1&${OWN_PARAM}=${link}`));
    expect(response!.headers.get("location")).toBe(`${ORIGIN}/collections/all?a=1`);
    expect(response!.headers.get("set-cookie")).toContain(ownVisitCookie(STORE_ID));
  });
  it("expires", () => {
    vi.useFakeTimers();
    try {
      const link = ownVisitLink(STORE_ID);
      vi.advanceTimersByTime(11 * 60_000);
      expect(ownDeviceFromLink(link, true)).toBeNull();
    } finally { vi.useRealTimers(); }
  });
  it("isn't counted", async () => {
    const { name, value } = ownDeviceCookie(STORE_ID, true);
    await send({ cookie: `${name}=${value}` });
    expect(state.visitCalls).toEqual([]);
  });
});

describe("joining a checkout to its visit", () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  it("does so for a visitor who may be remembered, and never fails the checkout", async () => {
    const product = seedProduct({ storefront_id: place.storefrontId }), key = siteKey(place), checkoutId = randomUUID(), visit = randomUUID();
    const cookie = `${visitorCookies(key).visit}=${visit}`;
    await rememberCheckout(request({ cookie }), checkoutId, { productId: product.id });
    await settle();
    expect(state.visitCalls).toMatchObject([{ name: "record_visit_checkout", args: { p_checkout: checkoutId, p_visit: visit, p_storefront: place.storefrontId } }]);
    await rememberCheckout(request({ cookie, "x-vercel-ip-country": "DE" }), checkoutId, { productId: product.id });
    await rememberCheckout(request({ cookie: `${cookie}; ${visitorCookies(key).choice}=no` }), checkoutId, { productId: product.id });
    await settle();
    expect(state.visitCalls).toHaveLength(1);
    state.dbError = true;
    await expect(rememberCheckout(request({ cookie }), checkoutId, { productId: product.id })).resolves.toBeUndefined();
  });
});

describe("ad pixels", () => {
  /** Runs a gated loader as a browser would, and says whether the pixel loaded. */
  function run(cookie: string, ask: boolean) {
    const listeners: ((event: { detail: string }) => void)[] = [], world = { loaded: 0 };
    const target = { addEventListener: (_: string, listener: (event: { detail: string }) => void) => listeners.push(listener), removeEventListener: () => {} };
    const window = new Proxy(target, { get: (object, key) => (object as Record<string, unknown>)[String(key)] });
    new Function("window", "document", "navigator", "world", "addEventListener", gated("world.loaded+=1;", { key: siteKey(place), ask }))(window, { cookie, ...target }, {}, world, target.addEventListener);
    const before = world.loaded;
    for (const listener of listeners) listener({ detail: "yes" });
    return [before, world.loaded];
  }
  it("wait for a yes in the UK and EU, load elsewhere, and stay off after a no", () => {
    const choice = visitorCookies(siteKey(place)).choice;
    expect(run("", true)).toEqual([0, 1]);
    expect(run(`${choice}=yes`, true)[0]).toBe(1);
    expect(run("", false)[0]).toBe(1);
    expect(run(`${choice}=no`, false)[0]).toBe(0);
  });
});
