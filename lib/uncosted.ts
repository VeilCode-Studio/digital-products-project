import "server-only";
import type { CatalogProduct, ProductVariant } from "./catalog.types";
import { getCatalogProduct, listProducts } from "./catalog";
import { withCjLookups } from "./cj-connections";
import { cjPidFromUrl } from "./cj";
import { findCjVariant } from "./cj-options";
import { deliveryTerms } from "./delivery-terms";
import { HttpError } from "./http";
import { MOST_UNCOSTED, type UncostedProduct } from "./profit-shared";
import { submittedCosts } from "./profit-check";
import { readAllIn } from "./read-all";
import { variantLabel } from "./storefront";
import { listStorefronts } from "./storefronts";
import type { StoreSite } from "./store-site";
import { cjDetails, recordSupplierCosts } from "./supplier-costs";
import { getSupabase } from "./supabase";

// Products about to go on sale whose cost isn't known. The merchant is asked once, before publishing, and can
// always go ahead: an unknown cost is said to be unknown, never counted as nothing.

type Sold = { id: string; options: Record<string, string>; price: number; cost: number | null; shipping: number | null };

const variantsOf = (storeId: string, productIds: string[]) => readAllIn<ProductVariant>(productIds, (part, from, to) =>
  getSupabase().from("product_variants").select("*").eq("store_id", storeId).eq("active", true).in("product_id", part).order("position").order("id").range(from, to),
() => new HttpError(503, "Your costs couldn't be read. Please try again."));
const asSold = (variant: ProductVariant): Sold => ({ id: variant.id, options: variant.options ?? {}, price: variant.price_amount, cost: variant.unit_cost ?? null, shipping: variant.supplier_shipping ?? null });

async function ask(storeId: string, products: CatalogProduct[], soldBy: (productId: string) => Sold[], goal?: number): Promise<UncostedProduct[]> {
  const missing = products.map((product) => ({ product, sold: soldBy(product.id).filter((option) => option.cost === null) })).filter(({ sold }) => sold.length).slice(0, MOST_UNCOSTED);
  if (!missing.length) return [];
  const terms = await deliveryTerms(storeId, missing.map(({ product }) => product), "US", goal === undefined ? undefined : new Map(missing.map(({ product }) => [product.id, goal])));
  return missing.map(({ product, sold }) => ({
    productId: product.id, name: product.name, currency: product.currency,
    options: sold.map((option) => ({ id: option.id, option: variantLabel(option.options) || null, price: option.price, cost: option.cost, shipping: option.shipping, terms: terms(product.id, option.price) })),
  }));
}

/** CJ's own cost for these options, when it answers quickly: the editor saves it right after the store. */
async function cjWillFill(storeId: string, wanted: { pid: string; sku: string | null; id: string }[]) {
  const found = new Set<string>();
  if (!wanted.length) return found;
  const look = async () => {
    for (const pid of new Set(wanted.map((entry) => entry.pid))) {
      const { variants } = await withCjLookups(storeId, () => cjDetails(pid));
      for (const entry of wanted) if (entry.pid === pid && findCjVariant(variants, entry.sku)) found.add(entry.id);
    }
  };
  // What CJ doesn't say in time is asked for instead.
  await Promise.race([look().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 6_000).unref?.())]);
  return new Set(found);
}

/** The first publish of a product from its editor, with what is typed there now, saved or not. */
export async function uncostedInEditor(storeId: string, body: Record<string, unknown>): Promise<UncostedProduct[]> {
  const product = typeof body.id === "string" ? await getCatalogProduct(body.id, storeId) : null;
  if (!product || product.kind !== "physical" || product.status === "published" || !Array.isArray(body.variants)) return [];
  const saved = new Map((await variantsOf(storeId, [product.id])).map((variant) => [variant.id, variant]));
  const typed = submittedCosts(body.variants);
  const sent = (body.variants as Record<string, unknown>[]).filter((entry) => entry && typeof entry === "object" && typeof entry.id === "string" && entry.active !== false && typeof entry.price_amount === "number").slice(0, 100).map((entry) => {
    const row = saved.get(entry.id as string), now = typed.get(entry.id as string);
    return {
      id: entry.id as string, options: (entry.options && typeof entry.options === "object" ? entry.options : {}) as Record<string, string>, price: entry.price_amount as number,
      cost: (now?.cost === undefined ? row?.unit_cost : now.cost) ?? null, shipping: (now?.shipping === undefined ? row?.supplier_shipping : now.shipping) ?? null,
      pid: cjPidFromUrl(typeof entry.supplier_url === "string" ? entry.supplier_url.trim() : null), sku: typeof entry.supplier_sku === "string" ? entry.supplier_sku : null,
    };
  });
  const filled = await cjWillFill(storeId, sent.flatMap(({ id, pid, sku, cost }) => pid && cost === null ? [{ id, pid, sku }] : []));
  return ask(storeId, [product], () => sent.filter(({ id }) => !filled.has(id)));
}

/** The first publish of a product as it is saved. A supplier's own price is looked up first. */
export async function uncostedProduct(storeId: string, productId: string): Promise<UncostedProduct[]> {
  const product = await getCatalogProduct(productId, storeId);
  if (!product || product.kind !== "physical" || product.status === "published") return [];
  let variants = await variantsOf(storeId, [product.id]);
  if (variants.some((variant) => (variant.unit_cost ?? null) === null && cjPidFromUrl(variant.supplier_url))) {
    try { await withCjLookups(storeId, () => recordSupplierCosts(storeId, product.id, undefined, [], 8_000)); variants = await variantsOf(storeId, [product.id]); } catch { /* CJ didn't answer: the merchant is asked. */ }
  }
  return ask(storeId, [product], () => variants.map(asSold));
}

/** The products publishing this storefront puts on sale: drafts, and any its live version doesn't have. */
export async function uncostedInStorefront(storeId: string, storefrontId: string | undefined, site: unknown): Promise<UncostedProduct[]> {
  const next = site as Pick<StoreSite, "freeShipping" | "productIds"> | null;
  if (!Array.isArray(next?.productIds)) return [];
  const [products, fronts] = await Promise.all([listProducts(false, undefined, storeId), listStorefronts(storeId)]);
  const live = new Set(fronts.find((row) => row.id === storefrontId)?.site_published?.productIds ?? []), chosen = new Set<unknown>(next.productIds);
  const starting = products.filter((product) => product.kind === "physical" && chosen.has(product.id) && (product.status !== "published" || !live.has(product.id)));
  if (!starting.length) return [];
  const variants = await variantsOf(storeId, starting.map((product) => product.id));
  return ask(storeId, starting, (id) => variants.filter((variant) => variant.product_id === id).map(asSold));
}
