import type { MarginRow } from "./margins";

// Client-safe grouping, filtering and sorting for the Margins list. One entry per product, however many variants it has.

export type MarginStatus = "nocost" | "loss" | "low" | "healthy";
export type MarginTab = "all" | "low" | "loss" | "healthy" | "nocost" | "check";
export type MarginSort = "margin-asc" | "margin-desc" | "profit-desc" | "name";
export type MarginProduct = {
  id: string; name: string; slug: string; image: string | null; sku: string | null; live: boolean; currency: string;
  rows: MarginRow[]; priceLow: number; priceHigh: number;
  /** Variants that have a cost; everything below is averaged over these. */
  costed: number; avgCost: number | null; avgProfit: number | null; avgMargin: number | null; worst: number | null;
  needsCheck: number; suppliers: string[];
};

export const MARGIN_TABS: { key: MarginTab; label: string }[] = [
  { key: "all", label: "All products" }, { key: "low", label: "Low margin" }, { key: "loss", label: "Loss making" },
  { key: "healthy", label: "Healthy" }, { key: "nocost", label: "Needs a cost" }, { key: "check", label: "Needs a check" },
];
export const MARGIN_SORTS: { key: MarginSort; label: string }[] = [
  { key: "margin-asc", label: "Lowest margin first" }, { key: "margin-desc", label: "Highest margin first" },
  { key: "profit-desc", label: "Most profit per unit" }, { key: "name", label: "Name A to Z" },
];
export const TARGET_CHOICES = [0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5];

export function groupProducts(rows: MarginRow[]): MarginProduct[] {
  const byProduct = new Map<string, MarginRow[]>();
  for (const row of rows) byProduct.set(row.productId, [...(byProduct.get(row.productId) ?? []), row]);
  return [...byProduct.values()].map((list) => {
    const first = list[0], costed = list.filter((row) => row.margin !== null && row.profit !== null);
    const mean = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
    const prices = list.map((row) => row.price);
    return {
      id: first.productId, name: first.productName, slug: first.productSlug, image: first.productImage, sku: list.find((row) => row.sku)?.sku ?? null,
      live: first.live, currency: first.currency, rows: list, priceLow: Math.min(...prices), priceHigh: Math.max(...prices),
      costed: costed.length,
      avgCost: mean(costed.map((row) => row.price - row.profit!)), avgProfit: mean(costed.map((row) => row.profit!)),
      avgMargin: mean(costed.map((row) => row.margin!)), worst: costed.length ? Math.min(...costed.map((row) => row.margin!)) : null,
      needsCheck: list.filter((row) => row.checkDue || row.alert).length,
      suppliers: [...new Set(list.map((row) => row.supplier ?? "none"))],
    };
  });
}

/** Judged on the thinnest variant, so one bad size can't hide behind good ones. */
export function statusOf(product: MarginProduct, target: number): MarginStatus {
  if (product.worst === null) return "nocost";
  return product.worst < 0 ? "loss" : product.worst < target ? "low" : "healthy";
}

export function tabCounts(products: MarginProduct[], target: number): Record<MarginTab, number> {
  const counts: Record<MarginTab, number> = { all: products.length, low: 0, loss: 0, healthy: 0, nocost: 0, check: 0 };
  for (const product of products) {
    counts[statusOf(product, target)]++;
    if (product.needsCheck) counts.check++;
  }
  return counts;
}

export function filterProducts(products: MarginProduct[], opts: { tab: MarginTab; q: string; supplier: string; sort: MarginSort; target: number }) {
  const q = opts.q.trim().toLowerCase();
  const kept = products.filter((product) => {
    if (opts.tab === "check" ? !product.needsCheck : opts.tab !== "all" && statusOf(product, opts.target) !== opts.tab) return false;
    if (opts.supplier !== "all" && !product.suppliers.includes(opts.supplier)) return false;
    return !q || product.name.toLowerCase().includes(q) || product.rows.some((row) => `${row.sku ?? ""} ${row.label}`.toLowerCase().includes(q));
  });
  // Products without a cost have no margin to rank, so they sit last either way.
  const by = (pick: (p: MarginProduct) => number | null, dir: 1 | -1) => (a: MarginProduct, b: MarginProduct) => {
    const x = pick(a), y = pick(b);
    return x === null || y === null ? (x === null ? 1 : 0) - (y === null ? 1 : 0) : (x - y) * dir;
  };
  return kept.sort(opts.sort === "name" ? (a, b) => a.name.localeCompare(b.name)
    : opts.sort === "margin-desc" ? by((p) => p.avgMargin, -1) : opts.sort === "profit-desc" ? by((p) => p.avgProfit, -1) : by((p) => p.worst, 1));
}

/** Catalog margin is profit as a share of price across every costed variant; the average is per unit. */
export function overall(rows: MarginRow[]) {
  const costed = rows.filter((row) => row.profit !== null);
  const price = costed.reduce((sum, row) => sum + row.price, 0), profit = costed.reduce((sum, row) => sum + row.profit!, 0);
  return { margin: price > 0 ? profit / price : null, avgProfit: costed.length ? profit / costed.length : null, costed: costed.length };
}

export const csvOf = (rows: MarginRow[]) => {
  const cell = (value: string | number | null) => value === null ? "" : `"${String(value).replace(/"/g, '""')}"`;
  const money = (cents: number | null) => cents === null ? null : (cents / 100).toFixed(2);
  const lines = [["Product", "Variant", "SKU", "Price", "Unit cost", "Supplier shipping", "Unit profit", "Margin %", "Supplier", "Last checked"].map(cell).join(",")];
  for (const row of rows) lines.push([row.productName, row.label, row.sku, money(row.price), money(row.unitCost), money(row.supplierShipping), money(row.profit),
    row.margin === null ? null : (row.margin * 100).toFixed(1), row.supplier ?? "", row.checkedAt?.slice(0, 10) ?? ""].map(cell).join(","));
  return lines.join("\n");
};

/** Products of no storefront: each has a store page of its own. */
export const STANDALONE = "standalone";
export const placeOf = (row: Pick<MarginRow, "storefrontId">) => row.storefrontId ?? STANDALONE;

/** The Store filter's choices: every place that has a product here. A lone place needs no filter. */
export function storeChoices(rows: MarginRow[], stores: { id: string; name: string }[]) {
  const used = new Set(rows.map(placeOf));
  const places = [...stores.filter((store) => used.has(store.id)), ...(used.has(STANDALONE) ? [{ id: STANDALONE, name: "Single-product stores" }] : [])];
  return places.length > 1 ? places : [];
}

const fromSupplier = (row: MarginRow) => row.supplier === "cj" || row.supplier === "printful";

/** What "Update all" would do to a list: the products CJ or Printful can price, and the figures they'd leave alone. */
export function updatePlan(products: MarginProduct[]) {
  const targets = products.filter((product) => product.rows.some(fromSupplier)), rows = targets.flatMap((product) => product.rows.filter(fromSupplier));
  return {
    targets: targets.map(({ id, name }) => ({ id, name })), variants: rows.length, cj: rows.filter((row) => row.supplier === "cj").length,
    skipped: products.length - targets.length,
    own: rows.filter((row) => row.supplier === "cj" ? row.unitCost !== null && (row.costSource === "manual" || row.costSource === "order") : row.costSource === "manual" && row.supplierShipping !== null).length,
  };
}
