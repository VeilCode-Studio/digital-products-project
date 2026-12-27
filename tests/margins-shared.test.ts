import { describe, expect, it } from "vitest";
import type { MarginRow } from "../lib/margins";
import { csvOf, filterProducts, groupProducts, overall, placeOf, statusOf, storeChoices, tabCounts, updatePlan } from "../lib/margins-shared";

let n = 0;
const row = (productId: string, name: string, price: number, cost: number | null, extra: Partial<MarginRow> = {}): MarginRow => {
  const profit = cost === null ? null : price - cost;
  return { variantId: `v${++n}`, productId, productName: name, productSlug: name.toLowerCase(), productImage: null, sku: null, live: true, storefrontId: null, label: "Default", price, currency: "usd",
    unitCost: cost, supplierShipping: null, margin: profit === null ? null : profit / price, profit, costSource: null, costUpdatedAt: null,
    supplierUrl: null, supplier: null, checkedAt: null, checkDue: false, alert: null, delivery: { paidBy: "own-rate", ownRate: 0 }, ...extra };
};
const rows = [
  row("tee", "Classic tee", 2400, 2112), row("tee", "Classic tee", 2400, 1000),   // thin variant 12%, good variant 58%
  row("mug", "Mug", 1600, 1000), row("cap", "Cap", 2000, 2120), row("bag", "Tote bag", 2200, null, { supplier: "aliexpress", checkDue: true }),
];

describe("one store at a time", () => {
  const stores = [{ id: "s1", name: "Morrow" }, { id: "s2", name: "Boundaries" }, { id: "s3", name: "Empty" }];
  const mixed = [
    row("dress", "Dress", 3800, 1000, { storefrontId: "s1", supplier: "cj", costSource: "cj" }), row("dress", "Dress", 3800, 1100, { storefrontId: "s1", supplier: "cj", costSource: "manual" }),
    row("mug", "Mug", 1600, 700, { storefrontId: "s2", supplier: "printful", costSource: "printful" }), row("lamp", "Lamp", 5000, 900),
  ];
  it("offers the stores that have products, and no filter when there is only one place", () => {
    expect(storeChoices(mixed, stores).map((item) => item.name)).toEqual(["Morrow", "Boundaries", "Single-product stores"]);
    expect(storeChoices(mixed.slice(0, 2), stores)).toEqual([]);
    expect(mixed.map(placeOf)).toEqual(["s1", "s1", "s2", "standalone"]);
  });
  it("plans an update of the products CJ and Printful can price, and counts figures that are the owner's own", () => {
    expect(updatePlan(groupProducts(mixed))).toEqual({ targets: [{ id: "dress", name: "Dress" }, { id: "mug", name: "Mug" }], variants: 3, cj: 2, skipped: 1, own: 1 });
    expect(updatePlan(groupProducts([mixed[3]])).targets).toEqual([]);
  });
});

describe("margins list", () => {
  const products = groupProducts(rows);
  it("groups variants under one product and judges it on the thinnest one", () => {
    expect(products).toHaveLength(4);
    const tee = products.find((p) => p.id === "tee")!;
    expect(tee.rows).toHaveLength(2);
    expect(tee.worst).toBeCloseTo(0.12);
    expect(statusOf(tee, 0.25)).toBe("low");
    expect(statusOf(tee, 0.1)).toBe("healthy");
    expect(statusOf(products.find((p) => p.id === "cap")!, 0.25)).toBe("loss");
    expect(statusOf(products.find((p) => p.id === "bag")!, 0.25)).toBe("nocost");
  });
  it("counts tabs and follows the target margin", () => {
    expect(tabCounts(products, 0.25)).toEqual({ all: 4, low: 1, loss: 1, healthy: 1, nocost: 1, check: 1 });
    expect(tabCounts(products, 0.5).healthy).toBe(0);
  });
  it("filters by tab, search and supplier, and sorts products without a cost last", () => {
    const opts = { tab: "all" as const, q: "", supplier: "all", sort: "margin-asc" as const, target: 0.25 };
    expect(filterProducts(products, opts).map((p) => p.id)).toEqual(["cap", "tee", "mug", "bag"]);
    expect(filterProducts(products, { ...opts, sort: "margin-desc" }).map((p) => p.id)).toEqual(["mug", "tee", "cap", "bag"]);
    expect(filterProducts(products, { ...opts, tab: "loss" }).map((p) => p.id)).toEqual(["cap"]);
    expect(filterProducts(products, { ...opts, tab: "check" }).map((p) => p.id)).toEqual(["bag"]);
    expect(filterProducts(products, { ...opts, q: "TOTE" }).map((p) => p.id)).toEqual(["bag"]);
    expect(filterProducts(products, { ...opts, supplier: "aliexpress" }).map((p) => p.id)).toEqual(["bag"]);
    expect(filterProducts(products, { ...opts, sort: "name" }).map((p) => p.id)).toEqual(["tee", "cap", "mug", "bag"].sort((a, b) => products.find((p) => p.id === a)!.name.localeCompare(products.find((p) => p.id === b)!.name)));
  });
  it("sums the catalog margin over costed variants only, and exports every variant", () => {
    const totals = overall(rows);
    expect(totals.costed).toBe(4);
    expect(totals.margin).toBeCloseTo((288 + 1400 + 600 - 120) / 8400, 4);
    const csv = csvOf(rows).split("\n");
    expect(csv).toHaveLength(6);
    expect(csv[0]).toContain("Unit profit");
  });
});
