import "server-only";
import { asShowcase, type ShowcaseProduct } from "./campaigns";
import { liveProducts } from "./site-products";
import { publishedSite } from "./storefronts";
import { getSupabase } from "./supabase";
import type { SiteProduct } from "./store-site";

// Which products an automation email shows when it is set to choose for each person: what the merchant linked to
// the thing they bought, then the same collection, then the rest of the shop in its own order. Never something
// they already have, and never a sold-out one.

export const PICKS = 3;
export type Shelf = { storeId: string; products: SiteProduct[]; collections: string[][] };

/** Everything one shop sells right now. */
export async function loadShelf(storeId: string, storefrontId: string | null): Promise<Shelf> {
  const [live, site] = await Promise.all([liveProducts(storeId), storefrontId ? publishedSite(storeId, storefrontId).catch(() => null) : null]);
  const order = new Map((site?.productIds ?? []).map((id, i) => [id, i]));
  return {
    storeId, collections: (site?.collections ?? []).map((c) => c.productIds),
    products: live.filter((p) => (p.storefrontId ?? null) === storefrontId && p.price != null && !p.soldOut).sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999)),
  };
}

export async function pickProducts(shelf: Shelf, latest: string[], bought: Set<string>, max = PICKS): Promise<ShowcaseProduct[]> {
  const free = shelf.products.filter((p) => !bought.has(p.id));
  if (!free.length) return [];
  let linked: string[] = [];
  if (latest.length) {
    const { data } = await getSupabase().from("products").select("related_ids").eq("store_id", shelf.storeId).in("id", latest);
    linked = ((data ?? []) as { related_ids?: string[] | null }[]).flatMap((row) => row.related_ids ?? []);
  }
  const together = new Set(shelf.collections.filter((ids) => ids.some((id) => latest.includes(id))).flat());
  const rank = (p: SiteProduct) => (linked.includes(p.id) ? 0 : together.has(p.id) ? 1 : 2);
  return Promise.all([...free].sort((a, b) => rank(a) - rank(b)).slice(0, max).map((p) => asShowcase(p, shelf.storeId)));
}
