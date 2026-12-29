import { describe, expect, it } from "vitest";
import { applyView, CODE_STATES, FIRST_VIEW, pageNumbers, readView, viewAddress, type RecordFacts } from "../lib/record-list";
import { readAll, readAllIn } from "../lib/read-all";

const now = Date.parse("2026-12-29T12:00:00Z");
const row = (name: string, patch: Partial<RecordFacts> = {}): RecordFacts => ({ name, state: "Live", text: [], storefrontId: "a", createdAt: "2026-12-01T00:00:00Z", endsAt: null, orders: 0, revenue: 0, currency: null, ...patch });
const show = (rows: RecordFacts[], patch: Partial<typeof FIRST_VIEW>) => applyView(rows, (entry) => entry, { ...FIRST_VIEW, ...patch }, now);
const names = (rows: RecordFacts[], patch: Partial<typeof FIRST_VIEW>) => show(rows, patch).rows.map((entry) => entry.name);

describe("long lists of sales and codes", () => {
  const rows = [
    row("SPRING", { text: ["Launch video"], endsAt: "2026-12-31T00:00:00Z", orders: 2, revenue: 500, currency: "usd" }),
    row("OLD", { state: "Expired", endsAt: "2026-12-02T00:00:00Z", orders: 9, revenue: 100, currency: "usd", createdAt: "2026-11-01T00:00:00Z" }),
    row("OFF", { state: "Paused", storefrontId: "b", createdAt: "2026-12-05T00:00:00Z" }),
    row("GONE", { state: "Used up", storefrontId: null }),
    row("SOON", { endsAt: "2026-12-30T00:00:00Z", createdAt: "2026-12-06T00:00:00Z" }),
  ];

  it("filters by status, and counts each status within the search and storefront", () => {
    expect(names(rows, { state: "expired" })).toEqual(["OLD"]);
    expect(names(rows, { state: "used-up" })).toEqual(["GONE"]);
    expect(show(rows, { state: "paused" }).counts).toEqual({ all: 5, live: 2, paused: 1, expired: 1, "used-up": 1 });
    // A code for every store shows under each storefront.
    expect(names(rows, { store: "b" })).toEqual(["OFF", "GONE"]);
    expect(show(rows, { store: "b" }).counts.live).toBeUndefined();
    expect(names(rows, { q: "video spring" })).toEqual(["SPRING"]);
  });

  it("shows someone on several storefronts' lists under each of them", () => {
    const people = [row("ann", { storefrontId: ["a", "b"] }), row("ben", { storefrontId: ["a"] }), row("cat", { storefrontId: [] })];
    expect(names(people, { store: "b" })).toEqual(["ann"]);
    expect(names(people, {})).toHaveLength(3);
  });

  it("defaults to 25 rows and keeps explicit smaller pages across reloads", () => {
    expect(readView({}, CODE_STATES, []).size).toBe(25);
    expect(viewAddress("/admin/discounts", { ...FIRST_VIEW, size: 10 })).toBe("/admin/discounts?size=10");
    expect(readView({size:"10"}, CODE_STATES, []).size).toBe(10);
  });

  it("sorts each way", () => {
    expect(names(rows, {})).toEqual(["SOON", "OFF", "SPRING", "GONE", "OLD"]);
    expect(names(rows, { sort: "ending" })).toEqual(["SOON", "SPRING", "OFF", "OLD", "GONE"]);
    expect(names(rows, { sort: "orders" }).slice(0, 2)).toEqual(["OLD", "SPRING"]);
    expect(names(rows, { sort: "revenue" }).slice(0, 2)).toEqual(["SPRING", "OLD"]);
    expect(names(rows, { sort: "name" })).toEqual(["GONE", "OFF", "OLD", "SOON", "SPRING"]);
  });

  it("pages, and falls back to the last page when the list gets shorter", () => {
    const many = Array.from({ length: 23 }, (_, index) => row(`C${index + 1}`));
    expect(show(many, { size: 10, page: 3 })).toMatchObject({ total: 23, pages: 3, page: 3, start: 20 });
    expect(show(many, { size: 10, page: 9 }).rows).toHaveLength(3);
    expect(pageNumbers(6, 12)).toEqual([1, null, 5, 6, 7, null, 12]);
    expect(pageNumbers(2, 4)).toEqual([1, 2, 3, 4]);
  });

  it("keeps the choices in the address, and ignores ones that don't exist", () => {
    const view = { ...FIRST_VIEW, q: "tik tok", state: "used-up", store: "b", page: 2 };
    const address = viewAddress("/admin/discounts", view, "?tab=codes&page=7");
    expect(address).toBe("/admin/discounts?tab=codes&q=tik+tok&status=used-up&store=b&page=2");
    expect(readView(Object.fromEntries(new URL(address, "https://x.test").searchParams), CODE_STATES, ["a", "b"])).toEqual(view);
    expect(readView({ status: "nope", store: "z", sort: "constructor", size: "9999", page: "-1", q: ["a"] }, CODE_STATES, ["a"])).toEqual(FIRST_VIEW);
    expect(viewAddress("/admin/discounts", FIRST_VIEW, "?status=live")).toBe("/admin/discounts");
    // A draft opened from elsewhere stays open.
    expect(viewAddress("/admin/campaigns", { ...FIRST_VIEW, state: "sent" }, "?edit=abc")).toBe("/admin/campaigns?edit=abc&status=sent");
  });

  it("reads past the database's limit, and asks for long lists in parts", async () => {
    const all = Array.from({ length: 1203 }, (_, index) => index);
    expect(await readAll(async (from, to) => ({ data: all.slice(from, to + 1), error: null }), () => new Error("no"))).toHaveLength(1203);
    const parts: number[] = [];
    await readAllIn(all.slice(0, 250).map(String), async (part) => { parts.push(part.length); return { data: [], error: null }; }, () => new Error("no"));
    expect(parts).toEqual([100, 100, 50]);
    await expect(readAll(async () => ({ data: null, error: {} }), () => new Error("no"))).rejects.toThrow("no");
  });
});
