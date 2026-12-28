import "server-only";
import { listProducts } from "./catalog";
import { listStorefronts } from "./storefronts";
import { getSupabase } from "./supabase";
import { printfulVariantId } from "./printful-shared";
import type { CatalogProduct } from "./catalog.types";

import { shopState } from "./shop-state";
import type { CatalogueItem } from "./product-catalogue-shared";
export * from "./product-catalogue-shared";

/** Every product in the workspace with its type and where it sells, plus each physical product's lowest price. */
export async function loadCatalogue(storeId: string) {
  const [products, storefronts, variants] = await Promise.all([
    listProducts(false, undefined, storeId),
    listStorefronts(storeId),
    getSupabase().from("product_variants").select("product_id, price_amount, active, sku, supplier_sku").eq("store_id", storeId),
  ]);
  if (variants.error) throw new Error("Could not load variant prices");
  const prices = new Map<string, number>();
  const skus = new Map<string,string[]>();
  const printed = new Set<string>();
  for (const row of (variants.data ?? []) as { product_id: string; price_amount: number; active: boolean; sku:string|null; supplier_sku: string | null }[]) {
    const codes = skus.get(row.product_id) ?? [];
    for(const code of [row.sku,row.supplier_sku]) if(code)codes.push(code);
    skus.set(row.product_id,codes);
    if (printfulVariantId(row.supplier_sku)) printed.add(row.product_id);
    if (row.active) prices.set(row.product_id, Math.min(row.price_amount, prices.get(row.product_id) ?? Infinity));
  }
  const names = new Map(storefronts.map((s) => [s.id, (s.site_draft ?? s.site_published)?.name || "Untitled storefront"]));
  const fronts = new Map(storefronts.map((s) => [s.id, s]));
  const items: CatalogueItem[] = (products as CatalogProduct[])
    // Products of a storefront that is gone or switched off are left out, as their storefront is.
    .filter((p) => !p.storefront_id || names.has(p.storefront_id))
    .map((p) => ({
      product: p,
      skus:skus.get(p.id),
      type: p.kind !== "physical" ? "digital" : printed.has(p.id) ? "pod" : "physical",
      place: p.storefront_id ?? "standalone",
      placeName: p.storefront_id ? names.get(p.storefront_id)! : p.kind === "physical" ? "Single-product store" : "Standalone page",
      state: shopState(p, p.storefront_id ? fronts.get(p.storefront_id) : null),
    }));
  return { items, prices, storefronts: storefronts.map((s) => ({ id: s.id, name: names.get(s.id)! })) };
}
