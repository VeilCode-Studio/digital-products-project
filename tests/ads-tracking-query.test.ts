import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedPhysicalStore, seedStorefront, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { starterSite } from "../lib/store-site";
import { adsTrackingPage } from "../lib/ads-tracking";
import { DEFAULT_PAGE_SIZE, filterSites, paginate, parseTrackingQuery, trackingHref, type TrackingQuery } from "../lib/ads-tracking-query";

beforeEach(() => { resetFakes(); vi.stubEnv("PINTEREST_APP_ID", ""); });

const base = parseTrackingQuery({});
const ID_A = "3aacc3d6-21c6-4223-b0ff-f87918085caf", ID_B = "9f1e2d3c-4b5a-4c6d-8e7f-0a1b2c3d4e5f";

describe("the Ads tracking address", () => {
  it("reads what the URL asks for and falls back to the defaults for anything else", () => {
    expect(base).toEqual({ tab: "all", q: "", platform: "all", setup: "all", pub: "all", page: 1, size: DEFAULT_PAGE_SIZE });
    expect(parseTrackingQuery({ tab: "stores", q: "  lumora ", platform: "meta", setup: "off", pub: "draft", page: "3", size: "25" }))
      .toEqual({ tab: "stores", q: "lumora", platform: "meta", setup: "off", pub: "draft", page: 3, size: 25 });
    expect(parseTrackingQuery({ tab: "nope", platform: "myspace", size: "7", page: "-4" })).toEqual(base);
  });
  it("builds short addresses, leaving defaults out", () => {
    expect(trackingHref("/admin/tracking", base)).toBe("/admin/tracking");
    expect(trackingHref("/admin/tracking", { ...base, q: "lumora", size: 25, page: 2 } as TrackingQuery)).toBe("/admin/tracking?q=lumora&size=25&page=2");
  });
  it("pages and clamps", () => {
    const items = Array.from({ length: 23 }, (_, i) => i);
    expect(paginate(items, 1, 10)).toMatchObject({ page: 1, pages: 3, rows: items.slice(0, 10) });
    expect(paginate(items, 99, 10)).toMatchObject({ page: 3, rows: [20, 21, 22] });
    expect(paginate([], 1, 10)).toMatchObject({ page: 1, pages: 1, rows: [] });
  });
});

describe("the Ads tracking list", () => {
  function seed() {
    seedStorefront({ ...starterSite("Lumora", "catalog"), id: ID_A });
    seedStorefront({ ...starterSite("Lumora", "catalog"), id: ID_B }, STORE_ID, false);
    seedPhysicalStore({ brand: { name: "Glow", tiktokPixelId: "C4ABCD1234EFGH5678IJ", metaPixelId: null }, status: "published" });
  }
  it("tells two places with the same name apart by a short ID", async () => {
    seed();
    const page = await adsTrackingPage(STORE_ID, base);
    const lumoras = page.rows.filter((row) => row.name === "Lumora");
    expect(lumoras).toHaveLength(2);
    expect(new Set(lumoras.map((row) => row.code)).size).toBe(2);
    expect(lumoras.map((row) => row.code)).toContain("#3AACC3");
    expect(page.rows.every((row) => row.terms === "")).toBe(true);
  });
  it("searches names, IDs (with or without #) and products", async () => {
    seed();
    const found = async (q: string) => (await adsTrackingPage(STORE_ID, { ...base, q })).rows.map((row) => row.name);
    expect(await found("glow")).toEqual(["Glow"]);
    expect(await found("#3aacc3")).toEqual(["Lumora"]);
    expect(await found("9f1e2d3c")).toEqual(["Lumora"]);
    expect(await found("nothing like this")).toEqual([]);
  });
  it("splits storefronts from single-product stores and counts each tab", async () => {
    seed();
    const stores = await adsTrackingPage(STORE_ID, { ...base, tab: "stores" });
    expect(stores.rows.map((row) => row.kind)).toEqual(["store"]);
    expect(stores.counts).toEqual({ all: 3, storefronts: 2, stores: 1 });
    const draft = await adsTrackingPage(STORE_ID, { ...base, tab: "storefronts", pub: "draft" });
    expect(draft.rows.map((row) => row.code)).toEqual(["#9F1E2D"]);
    expect(draft.counts).toEqual({ all: 1, storefronts: 1, stores: 0 });
  });
  it("filters by platform and setup, and only returns the requested page", async () => {
    seed();
    const sites = (await adsTrackingPage(STORE_ID, { ...base, size: 50 })).rows;
    const withTikTok = filterSites(sites.map((s) => ({ ...s, terms: s.name.toLowerCase() })), { ...base, platform: "tiktok", setup: "on" });
    expect(withTikTok.map((s) => s.name)).toEqual(["Glow"]);
    const noPinterest = await adsTrackingPage(STORE_ID, { ...base, platform: "pinterest" });
    expect(noPinterest.rows.every((row) => row.kind === "storefront")).toBe(true);
    const first = await adsTrackingPage(STORE_ID, { ...base, size: 5 });
    expect(first).toMatchObject({ total: 3, pages: 1, page: 1, size: 5 });
    const clamped = await adsTrackingPage(STORE_ID, { ...base, page: 9 });
    expect(clamped.page).toBe(1);
  });
  it("pages through a large workspace without sending it all", async () => {
    for (let i = 0; i < 37; i++) seedStorefront({ ...starterSite(`Shop ${i}`, "catalog"), id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}` });
    const second = await adsTrackingPage(STORE_ID, { ...base, page: 2, size: 10 });
    expect(second).toMatchObject({ total: 37, pages: 4, page: 2 });
    expect(second.rows).toHaveLength(10);
    expect(second.channels.find((c) => c.key === "tiktok")!.of).toBe(37);
    expect(state.storefronts.length).toBe(37);
  });
});
