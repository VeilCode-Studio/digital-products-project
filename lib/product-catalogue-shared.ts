/** The products list’s types and filters, without the database, so tests and pages share them. */
import type { CatalogProduct } from "./catalog.types";
import type { ShopState } from "./shop-state";

export type ProductType = "digital" | "physical" | "pod";
export const PRODUCT_TYPE_LABELS: Record<ProductType, string> = { digital: "Digital", physical: "Physical", pod: "Print on demand" };
export type CatalogueFilters = { type: ProductType | "all"; place: string; status: "all" | "published" | "draft"; q: string };
export type CatalogueItem = { product: CatalogProduct; skus?:string[]; type: ProductType; place: string; placeName: string; /** Whether shoppers can really open it. */ state: ShopState };

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

/** Reads the list's filters from the address; anything unknown falls back to showing everything. */
export function parseCatalogueFilters(params: Record<string, string | string[] | undefined>): CatalogueFilters {
  const type = one(params.type);
  const status = one(params.status);
  return {
    type: type === "digital" || type === "physical" || type === "pod" ? type : "all",
    place: one(params.in).slice(0, 64) || "all",
    status: status === "published" || status === "draft" ? status : "all",
    q: one(params.q).trim().slice(0, 80),
  };
}

export function filterCatalogue(items: CatalogueItem[], filters: CatalogueFilters, skip: (keyof CatalogueFilters)[] = []) {
  const q = filters.q.toLowerCase();
  return items.filter((item) =>
    (skip.includes("type") || filters.type === "all" || item.type === filters.type)
    && (skip.includes("place") || filters.place === "all" || item.place === filters.place)
    && (skip.includes("status") || filters.status === "all" || item.product.status === filters.status)
    && (skip.includes("q") || !q || item.product.name.toLowerCase().includes(q) || item.product.slug.toLowerCase().includes(q) || item.skus?.some(code=>code.toLowerCase().includes(q))));
}
