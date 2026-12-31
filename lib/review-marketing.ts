import "server-only";
import { getSupabase } from "./supabase";
import { publicProductUrl } from "./domains";
import { HttpError } from "./http";
import { getDeployment } from "./env";
import { blockRefs, placeReview, placeReviews, type PlacedReview, type PlacedReviews, type ReviewRef, type UsableReview } from "./review-refs";
import type { CatalogProduct } from "./catalog.types";
import type { Order } from "./database.types";
import type { Review } from "./reviews";
import type { StoreSite } from "./store-site";

// The one rule for which reviews a shop may use in its marketing. All of it is read when the review is shown,
// so a review that is hidden, withdrawn, refunded, or whose buyer changes their mind stops showing everywhere.

const LISTED = 100;

/** Test payments never count on the live site. */
export const testOrder = (order: Pick<Order, "stripe_session_id">) => getDeployment().production && order.stripe_session_id.startsWith("cs_test_");

/** Whether an order was really bought: paid by card or gift card, and not by the shop's owner. */
export async function realPurchase(order: Order) {
  if (testOrder(order)) return false;
  const db = getSupabase();
  if (!((order.amount_total ?? 0) > 0)) {
    // A gift card somebody bought counts as payment; one the shop gave away doesn't.
    const used = await db.from("gift_card_redemptions").select("gift_card_id").eq("stripe_session_id", order.stripe_session_id).maybeSingle();
    if (used.error) throw new HttpError(503, "Reviews are temporarily unavailable.");
    if (!used.data) return false;
    const card = await db.from("gift_cards").select("source").eq("id", used.data.gift_card_id).eq("store_id", order.store_id).maybeSingle();
    if (card.error) throw new HttpError(503, "Reviews are temporarily unavailable.");
    if (card.data?.source !== "purchase") return false;
  }
  const { data: store, error } = await db.from("stores").select("owner_user_id").eq("id", order.store_id).maybeSingle();
  if (error || !store) throw new HttpError(503, "Reviews are temporarily unavailable.");
  if (!store.owner_user_id) return true;
  const owner = await db.auth.admin.getUserById(store.owner_user_id);
  if (owner.error && owner.error.status !== 404) throw new HttpError(503, "Reviews are temporarily unavailable.");
  return owner.data.user?.email?.trim().toLowerCase() !== order.email.trim().toLowerCase();
}

/** The reviews this workspace may use, newest first; with `ids`, only those. Throws when they can't be read. */
export async function usableReviews(storeId: string, ids?: string[]): Promise<UsableReview[]> {
  if (ids && !ids.length) return [];
  const db = getSupabase();
  let query = db.from("reviews").select("*").eq("store_id", storeId).eq("status", "approved").eq("marketing_ok", true).eq("verified", true);
  if (ids) query = query.in("id", [...new Set(ids)]);
  const { data, error } = await query.order("created_at", { ascending: false }).limit(LISTED);
  if (error) throw new HttpError(503, "Reviews are temporarily unavailable.");
  const rows = ((data ?? []) as Review[]).filter((row) => row.title || row.body);
  if (!rows.length) return [];
  const [orders, products] = await Promise.all([
    db.from("orders").select("id, amount_total, refunded_amount, cancelled_at").eq("store_id", storeId).in("id", rows.map((row) => row.order_id)),
    db.from("products").select("id, name, status, deleted_at, storefront_id").eq("store_id", storeId).in("id", [...new Set(rows.map((row) => row.product_id))]),
  ]);
  if (orders.error || products.error) throw new HttpError(503, "Reviews are temporarily unavailable.");
  const kept = new Set(((orders.data ?? []) as Pick<Order, "id" | "amount_total" | "refunded_amount" | "cancelled_at">[])
    .filter((order) => !order.cancelled_at && !((order.refunded_amount ?? 0) > 0 && (order.refunded_amount ?? 0) >= (order.amount_total ?? 0))).map((order) => order.id));
  const live = new Map(((products.data ?? []) as Pick<CatalogProduct, "id" | "name" | "status" | "deleted_at" | "storefront_id">[])
    .filter((product) => product.status === "published" && !product.deleted_at).map((product) => [product.id, product]));
  return rows.flatMap((row) => {
    const product = live.get(row.product_id);
    return product && kept.has(row.order_id) ? [{
      id: row.id, productId: product.id, productName: product.name, storefrontId: product.storefront_id ?? null,
      rating: row.rating, title: row.title, body: row.body, name: row.display_name, createdAt: row.created_at,
    }] : [];
  });
}

/**
 * The reviews a storefront's blocks show. Nothing is read when no block uses one, and a failure leaves them out
 * rather than taking the page down. Only reviews of this storefront's own products count.
 */
export async function siteReviews(storeId: string, site: Pick<StoreSite, "productIds">, sections: Parameters<typeof blockRefs>[0]): Promise<PlacedReviews> {
  const refs = blockRefs(sections);
  if (!refs.length) return {};
  try {
    return placeReviews(refs, (await usableReviews(storeId, refs.map((ref) => ref.id))).filter((review) => site.productIds.includes(review.productId)));
  } catch (error) {
    console.error("Reviews unavailable", error instanceof Error ? error.message.slice(0, 200) : "");
    return {};
  }
}

/** A review inside an email: everything absolute, with the shop it belongs to. */
export type EmailReview = PlacedReview & { productName: string; storefrontId: string | null; url: string };
export async function emailReviews(storeId: string, refs: ReviewRef[]): Promise<(EmailReview | null)[]> {
  const usable = new Map((await usableReviews(storeId, refs.map((ref) => ref.id))).map((review) => [review.id, review]));
  const ids = [...new Set([...usable.values()].map((review) => review.productId))];
  const { data } = ids.length ? await getSupabase().from("products").select("*").eq("store_id", storeId).in("id", ids) : { data: [] };
  const products = new Map(((data ?? []) as CatalogProduct[]).map((product) => [product.id, product]));
  return Promise.all(refs.map(async (ref) => {
    const review = usable.get(ref.id), placed = placeReview(ref, review), product = review && products.get(review.productId);
    if (!placed || !product) return null;
    const url = new URL(await publicProductUrl(product));
    url.searchParams.set("review", placed.id); url.hash = `review-${placed.id}`;
    return { ...placed, productName: product.name, storefrontId: product.storefront_id ?? null, url: url.toString() };
  }));
}
