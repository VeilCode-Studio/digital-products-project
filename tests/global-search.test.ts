import { beforeEach, describe, expect, it } from "vitest";
import { resetFakes, seedOrder, seedPhysicalOrder, seedPhysicalStore, seedProduct, seedStorefront, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { starterSite } from "../lib/store-site";
import { searchWorkspace } from "../lib/global-search";
import { cleanQuery, EXTRA_PAGES, groupHits, rankPages, scoreText } from "../lib/global-search-shared";

beforeEach(() => resetFakes());
const OTHER = "00000000-0000-4000-8000-0000000000aa";

describe("cleaning a query before it reaches a database filter", () => {
  it("drops characters that would change an or() filter or a LIKE pattern", () => {
    expect(cleanQuery("a,b)(c%_\\\"d*")).toBe("a b c d");
    expect(cleanQuery("  anna@shop.com  ")).toBe("anna@shop.com");
    expect(cleanQuery("ÉLAN  café")).toBe("ÉLAN café");
    expect(cleanQuery(42)).toBe("");
    expect(cleanQuery("x".repeat(500))).toHaveLength(80);
  });
});

describe("ranking pages and shortcuts", () => {
  it("needs every word, and puts a title that starts with it first", () => {
    expect(scoreText("refund order", "Refunds and cancellations", "Orders return")).toBeGreaterThan(0);
    expect(scoreText("pixel zzz", "TikTok and Meta pixels")).toBe(0);
    const ranked = rankPages(EXTRA_PAGES, "pixel");
    expect(ranked[0].title).toMatch(/pixels/i);
    expect(rankPages(EXTRA_PAGES, "stripe")[0].href).toBe("/admin/connections");
    expect(rankPages(EXTRA_PAGES, "nothing-like-this")).toEqual([]);
  });
  it("groups hits in display order and drops empty groups", () => {
    const groups = groupHits([
      { id: "1", group: "orders", title: "A", href: "/x" },
      { id: "2", group: "products", title: "B", href: "/y" },
    ]);
    expect(groups.map((g) => g.group)).toEqual(["products", "orders"]);
  });
});

describe("workspace search", () => {
  it("finds records across the workspace and links to the right page", async () => {
    seedProduct({ name: "Launch Planner" });
    seedPhysicalStore({ name: "Launch Lamp" });
    const order = seedOrder({ email: "launch.fan@example.com" });
    state.discount_codes.push({ id: "d1", store_id: STORE_ID, code: "LAUNCH20", label: "Launch week", percent_off: 20, active: true, created_at: new Date().toISOString() });
    state.subscribers.push({ id: "s1", store_id: STORE_ID, email: "launch@list.test", created_at: new Date().toISOString() });
    seedStorefront({ ...starterSite("Launchpad Studio", "catalog"), id: "3aacc3d6-21c6-4223-b0ff-f87918085caf" });
    const hits = await searchWorkspace(STORE_ID, "launch");
    const by = (group: string) => hits.filter((hit) => hit.group === group);
    expect(by("products").map((h) => h.title).sort()).toEqual(["Launch Lamp", "Launch Planner"]);
    expect(by("products")[0].href).toMatch(/^\/admin\/products\//);
    expect(by("orders")).toHaveLength(1);
    expect(by("orders")[0].href).toBe(`/admin/orders?order=${order.id}`);
    expect(by("discounts")[0]).toMatchObject({ title: "LAUNCH20", href: "/admin/discounts", badge: "Active" });
    expect(by("subscribers")[0].title).toBe("launch@list.test");
    expect(by("storefronts")[0]).toMatchObject({ title: "Launchpad Studio", href: "/admin/site/3aacc3d6-21c6-4223-b0ff-f87918085caf" });
  });

  it("sends a physical order to its card in Fulfilment", async () => {
    const order = seedPhysicalOrder({ email: "lamp.buyer@example.com", fulfillment_status: "shipped" });
    const hit = (await searchWorkspace(STORE_ID, "lamp.buyer")).find((h) => h.group === "orders")!;
    expect(hit.href).toBe(`/admin/fulfillment?status=shipped#order-${order.id}`);
  });

  it("never returns another workspace's records", async () => {
    seedOrder({ email: "secret@elsewhere.test", store_id: OTHER });
    state.subscribers.push({ id: "s2", store_id: OTHER, email: "secret@list.test", created_at: new Date().toISOString() });
    expect(await searchWorkspace(STORE_ID, "secret")).toEqual([]);
  });

  it("ignores queries that are too short or only punctuation, and caps each group", async () => {
    for (let i = 0; i < 9; i++) seedOrder({ email: `bulk${i}@example.com` });
    expect(await searchWorkspace(STORE_ID, "b")).toEqual([]);
    expect(await searchWorkspace(STORE_ID, "%,()")).toEqual([]);
    expect((await searchWorkspace(STORE_ID, "bulk")).filter((hit) => hit.group === "orders")).toHaveLength(5);
  });

  it("shows affiliates and gift cards only when those apps are installed", async () => {
    state.affiliates.push({ id: "a1", store_id: STORE_ID, code: "ANNA10", name: "Anna", email: "anna@x.test", clicks: 3, created_at: new Date().toISOString() });
    expect((await searchWorkspace(STORE_ID, "anna")).some((hit) => hit.group === "affiliates")).toBe(false);
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "affiliates" });
    const { searchWorkspace: fresh } = await import("../lib/global-search");
    expect((await fresh(STORE_ID, "anna")).some((hit) => hit.group === "affiliates")).toBe(true);
  });
});
