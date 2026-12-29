import "server-only";
import { getSupabase } from "./supabase";
import { getStripe } from "./stripe";
import { HttpError } from "./http";
import { STORE_UUID } from "./storefront-paths";
import { publishedSite } from "./store-sites";
import { currentStripeConnection } from "./payment-connections";
import { discountedUnit, offerFor, parseStorePage, type QuantityOffer } from "./store-page";
import { codeDiscount, coveredProducts, offerLabel, type Offer, type Scoped } from "./code-scope";
import { normalizeCode, type DiscountCode } from "./discount-codes";
import { saleState, type Sale } from "./sales-shared";
import type { StoreSite } from "./store-site";
import type { CartSelection } from "./cart-types";
import type { CatalogProduct, ProductVariant } from "./catalog.types";

// Codes typed in the bag. PodStore checks a code here, and again when the checkout is opened. One limited to a
// storefront, a collection or products is something Stripe can't check (it limits a code to 100 saved products,
// and bags are priced on the spot), so Stripe gets the amount already worked out; it has no Stripe promotion code,
// and typing it on Stripe's own page is refused. A code for everything has one: checkout applies that, so Stripe
// counts its uses whether it was typed in the bag or on Stripe's page.

/** A code that works in this storefront right now. */
export type BagCode = Offer & Scoped & {
  code: string; endsAt: string | null;
  /** Its Stripe promotion code, for one that works on everything, and the Stripe account that holds it. */
  promotion: { id: string; accountId: string | null; livemode: boolean } | null;
};
type Line = { productId: string; unitAmount: number; quantity: number };
const NOT_FOUND = "We don't recognize that code. Check the spelling. Gift cards go in on the payment page.";

/** The code's rules. A sale's code follows its sale, whatever its own row says. */
async function readCode(storeId: string, code: string): Promise<{ row: DiscountCode; sale: Sale | null } | null> {
  const db = getSupabase();
  const { data, error } = await db.from("discount_codes").select("*").eq("store_id", storeId).eq("code", code).maybeSingle();
  if (error) throw new HttpError(503, "Codes can't be checked right now. Please try again.");
  const row = data as DiscountCode | null;
  if (!row?.sale_id) return row ? { row, sale: null } : null;
  const found = await db.from("sales").select("*").eq("store_id", storeId).eq("id", row.sale_id).maybeSingle();
  if (found.error) throw new HttpError(503, "Codes can't be checked right now. Please try again.");
  const sale = found.data as Sale | null;
  return sale ? { row, sale } : null;
}

export async function timesUsed(storeId: string, code: string) {
  const { count, error } = await getSupabase().from("orders").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("discount_code", code);
  if (error) throw new HttpError(503, "Codes can't be checked right now. Please try again.");
  return count ?? 0;
}

/** Reads a code a shopper gave in this storefront's bag, or says in plain words why it can't be used. */
export async function bagCode(storeId: string, site: StoreSite, raw: unknown, now = Date.now()): Promise<BagCode> {
  const code = normalizeCode(raw);
  if (!code || code.length > 24) throw new HttpError(409, NOT_FOUND);
  const found = await readCode(storeId, code);
  if (!found) throw new HttpError(409, NOT_FOUND);
  const { row, sale } = found;
  const rules = sale ?? row, everywhere = (rules.scope ?? "all") === "all";
  if (!everywhere && (!site.id || rules.storefront_id !== site.id)) throw new HttpError(409, `${code} doesn't work in this store.`);
  const state = sale ? saleState(sale, now) : null;
  // A draft's code isn't out yet, so it is as unknown as any other word.
  if (state === "Draft" || state === "Scheduled" || (!sale && row.starts_at && Date.parse(row.starts_at) > now)) throw new HttpError(409, NOT_FOUND);
  if (sale ? state !== "Running" : row.expires_at && Date.parse(row.expires_at) <= now) throw new HttpError(409, `${code} has ended.`);
  if (!sale && row.max_redemptions !== null && (await timesUsed(storeId, code)) >= row.max_redemptions) throw new HttpError(409, `${code} has been used up.`);
  if (!sale && !row.active) throw new HttpError(409, `${code} isn't available right now.`);
  return {
    code, percent_off: rules.percent_off, amount_off: rules.amount_off, currency: rules.currency,
    scope: everywhere ? "all" : rules.scope, storefront_id: rules.storefront_id, collection_id: rules.collection_id, product_ids: rules.product_ids ?? [],
    endsAt: sale ? sale.ends_at : row.expires_at,
    promotion: everywhere && row.stripe_promotion_code_id ? { id: row.stripe_promotion_code_id, accountId: row.stripe_account_id ?? null, livemode: !!row.livemode } : null,
  };
}

/** What a code takes off these lines, refusing one that takes nothing or leaves too little for Stripe to charge. */
export function priceCode(code: BagCode, site: StoreSite, lines: Line[], currency: string) {
  if (code.amount_off && code.currency !== currency) throw new HttpError(409, `${code.code} only works on orders in ${(code.currency ?? "usd").toUpperCase()}.`);
  const amount = codeDiscount(code, coveredProducts(code, site), lines, currency);
  if (!amount) {
    const collection = code.scope === "collection" ? site.collections.find((entry) => entry.id === code.collection_id)?.name : null;
    throw new HttpError(409, collection ? `${code.code} works on ${collection}. Add something from it to use the code.` : `${code.code} doesn't work on anything in your bag.`);
  }
  if (lines.reduce((sum, line) => sum + line.unitAmount * line.quantity, 0) - amount < 50) throw new HttpError(409, `Add a little more to your bag to use ${code.code}.`);
  return amount;
}

/** The bag's lines at the store's own prices, bundle prices included. Unavailable items are left for checkout to report. */
async function bagLines(storeId: string, site: StoreSite, items: CartSelection[]) {
  const ids = items.map((item) => item.productId), db = getSupabase();
  const variantIds = items.flatMap((item) => item.variantId ?? []);
  const [products, variants] = await Promise.all([
    db.from("products").select("*").eq("store_id", storeId).eq("status", "published").in("id", ids),
    variantIds.length ? db.from("product_variants").select("*").eq("store_id", storeId).eq("active", true).in("id", variantIds) : { data: [], error: null },
  ]);
  if (products.error || variants.error) throw new HttpError(503, "Codes can't be checked right now. Please try again.");
  const byId = new Map(((products.data ?? []) as CatalogProduct[]).filter((p) => p.storefront_id === site.id && site.productIds.includes(p.id)).map((p) => [p.id, p]));
  const options = new Map(((variants.data ?? []) as ProductVariant[]).map((v) => [v.id, v]));
  const currencies = new Set<string>();
  const lines = items.flatMap((item): Line[] => {
    const product = byId.get(item.productId);
    if (!product) return [];
    currencies.add(product.currency);
    if (product.kind === "digital") return product.price_amount ? [{ productId: product.id, unitAmount: product.price_amount, quantity: 1 }] : [];
    const variant = item.variantId ? options.get(item.variantId) : null;
    if (!variant || variant.product_id !== product.id) return [];
    return [{ productId: product.id, unitAmount: discountedUnit(variant.price_amount, offerFor(bundleOffers(product), item.quantity)), quantity: item.quantity }];
  });
  if (currencies.size > 1) throw new HttpError(409, "Choose items in the same currency for one checkout.");
  return { lines, currency: [...currencies][0] ?? "usd" };
}

export function bundleOffers(product: Pick<CatalogProduct, "id" | "store_id" | "page">): QuantityOffer[] {
  try {
    const hero = parseStorePage(product.page, product.store_id, product.id).sections.find((section) => section.type === "hero");
    return hero?.type === "hero" ? hero.data.offers : [];
  } catch { return []; }
}

/** The bag's code box: what a code takes off the bag as it is. Reads only; checkout works it out again. */
export async function quoteBagCode(storeId: unknown, storefrontId: unknown, raw: unknown, items: CartSelection[]) {
  if (typeof storeId !== "string" || !STORE_UUID.test(storeId) || (storefrontId !== undefined && (typeof storefrontId !== "string" || !STORE_UUID.test(storefrontId))))
    throw new HttpError(400, "Refresh the page and try again.");
  const site = await publishedSite(storeId, storefrontId as string | undefined);
  if (!site) throw new HttpError(404, "This storefront is not available.");
  const code = await bagCode(storeId, site, raw);
  const { lines, currency } = await bagLines(storeId, site, items);
  return { code: code.code, label: offerLabel(code), amount: priceCode(code, site, lines, currency), endsAt: code.endsAt };
}

/** Whether a code works in this storefront right now, its own or one for every store, which is when the bag shows the box. */
export async function hasBagCodes(storeId: string, storefrontId: string, now = Date.now()) {
  const { data } = await getSupabase().from("discount_codes").select("id, active, scope, storefront_id, starts_at, expires_at").eq("store_id", storeId).eq("active", true);
  return ((data ?? []) as Pick<DiscountCode, "active" | "scope" | "storefront_id" | "starts_at" | "expires_at">[]).some((row) =>
    row.active && ((row.scope ?? "all") === "all" || row.storefront_id === storefrontId) && (!row.starts_at || Date.parse(row.starts_at) <= now) && (!row.expires_at || Date.parse(row.expires_at) > now));
}

const MINUTE = 60_000;
/** A reservation this old without a checkout is started again, since Stripe needs a checkout to stay open for 30 minutes. */
export const CODE_RESERVATION = 3 * MINUTE;
/**
 * When a checkout with a code closes: with the code, but Stripe keeps every checkout open for at least half an
 * hour. Counted from the reservation, so a repeated request asks Stripe for exactly the same thing.
 */
export function checkoutCloses(reservedAt: string, endsAt: string | null) {
  const start = Date.parse(reservedAt), last = start + 23 * 60 * MINUTE;
  return Math.floor(Math.max(start + 35 * MINUTE, Math.min(endsAt ? Date.parse(endsAt) : last, last)) / 1000);
}

/** Closes the unpaid checkouts opened with a code, once it has stopped or changed. Paid ones are left alone. */
export async function closeCheckouts(storeId: string, code: string) {
  const { data } = await getSupabase().from("checkouts").select("id, stripe_session_id, payment_connection_id").eq("store_id", storeId).eq("discount_code", code)
    .gte("created_at", new Date(Date.now() - 24 * 60 * MINUTE).toISOString()).not("stripe_session_id", "is", null).is("expired_at", null).limit(200);
  const open = (data ?? []) as { id: string; stripe_session_id: string; payment_connection_id: string | null }[];
  if (!open.length) return 0;
  const connection = await currentStripeConnection(storeId).catch(() => null);
  let closed = 0;
  for (let start = 0; start < open.length; start += 5)
    await Promise.all(open.slice(start, start + 5).map(async (row) => {
      const account = row.payment_connection_id && row.payment_connection_id === connection?.id ? connection.external_account_id : null;
      // Stripe refuses for one that was just paid or has already closed, which is fine.
      try { await getStripe().checkout.sessions.expire(row.stripe_session_id, {}, account ? { stripeAccount: account } : {}); closed++; } catch { /* nothing left to close */ }
    }));
  return closed;
}
