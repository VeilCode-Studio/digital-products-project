import "server-only";
import type Stripe from "stripe";
import { getSupabase } from "./supabase";
import { getStripe } from "./stripe";
import { HttpError } from "./http";
import { STORE_ID } from "./store-config";
import { paymentContext, stripeLivemode, stripeOptions } from "./payment-connections";
import { GIFT_CARD_PAYMENT, offerLabel, type CodeScope } from "./code-scope";
import { saleState, type Sale } from "./sales-shared";
import { parseScope } from "./code-targets";
import { closeCheckouts } from "./bag-codes";
import { readAll, readAllIn } from "./read-all";

// Discount codes. One that works on everything is typed at Stripe Checkout (allow_promotion_codes is on). One
// limited to a storefront, a collection or products is typed in the bag and checked by PodStore instead
// (lib/bag-codes.ts), and a sale's code follows its sale (lib/sales.ts). For the first kind, Stripe holds and enforces each code (a coupon plus a promotion code, in whichever account takes
// payments); the discount_codes table remembers them so paid orders can be credited to their code.
// Free to run: Stripe charges nothing extra for promotion codes.

export type DiscountCode = {
  id: string; store_id: string; code: string; percent_off: number | null; amount_off: number | null; currency: string | null;
  max_redemptions: number | null; expires_at: string | null; active: boolean; label: string | null;
  /** What it works on. Everything but "all" is checked by PodStore and has no Stripe ids. */
  scope: CodeScope; storefront_id: string | null; collection_id: string | null; product_ids: string[];
  starts_at: string | null; sale_id: string | null;
  stripe_coupon_id: string | null; stripe_promotion_code_id: string | null; stripe_account_id: string | null; livemode: boolean;
  created_at: string; updated_at: string;
};
export type CodeStats = { orders: number; revenue: number; discounted: number; currency: string | null };
export type CodeState = "Live" | "Not started" | "Paused" | "Stopped" | "Used up" | "Expired";
export type DiscountCodeRow = DiscountCode & { stats: CodeStats; usable: boolean; state: CodeState };

export const CODE_PATTERN = /^[A-Z0-9]+(-[A-Z0-9]+)*$/;

/** "tiktok 10" → "TIKTOK10". Shoppers type codes in any case; Stripe matches them case-insensitively. */
export function normalizeCode(value: unknown) {
  return typeof value === "string" ? value.normalize("NFKD").replace(/\p{M}/gu, "").toUpperCase().replace(/[\s_]+/g, "").replace(/[^A-Z0-9-]/g, "").replace(/-+/g, "-").replace(/^-|-$/g, "") : "";
}
export function codeProblem(code: string) {
  if (code.length < 3) return "Use at least 3 letters or numbers.";
  if (code.length > 24) return "Keep it to 24 characters or fewer.";
  if (!CODE_PATTERN.test(code)) return "Use letters, numbers and single hyphens.";
  return null;
}

/** Whether the code would still be accepted (active, started, not expired, uses left). */
export function codeUsable(code: Pick<DiscountCode, "active" | "expires_at" | "max_redemptions"> & { starts_at?: string | null }, orders: number, now = Date.now()) {
  return code.active && (!code.starts_at || Date.parse(code.starts_at) <= now) && (!code.expires_at || Date.parse(code.expires_at) > now) && (code.max_redemptions === null || orders < code.max_redemptions);
}

/** Where a code stands, in one word for the owner. A sale's code follows its sale. An end date that has passed wins over a pause. */
export function codeState(code: Pick<DiscountCode, "active" | "expires_at" | "max_redemptions"> & { starts_at?: string | null }, orders: number, sale: Parameters<typeof saleState>[0] | null = null, now = Date.now()): CodeState {
  if (sale) return ({ Draft: "Not started", Scheduled: "Not started", Running: "Live", Stopped: "Stopped", Ended: "Expired" } as const)[saleState(sale, now)];
  if (code.expires_at && Date.parse(code.expires_at) <= now) return "Expired";
  if (code.max_redemptions !== null && orders >= code.max_redemptions) return "Used up";
  if (!code.active) return "Paused";
  return code.starts_at && Date.parse(code.starts_at) > now ? "Not started" : "Live";
}

export function describeDiscount(code: Pick<DiscountCode, "percent_off" | "amount_off" | "currency">) {
  return offerLabel(code);
}

export async function listDiscountCodes(storeId = STORE_ID): Promise<DiscountCodeRow[]> {
  const db = getSupabase(), failed = () => new HttpError(503, "Discount codes are temporarily unavailable.");
  const codes = await readAll<DiscountCode>((from, to) => db.from("discount_codes").select("*").eq("store_id", storeId).order("created_at", { ascending: false }).order("id").range(from, to), failed);
  type Paid = { discount_code: string; amount_total: number | null; discount_amount: number | null; currency: string | null; refunded_amount: number | null };
  const [orders, linked] = await Promise.all([
    readAllIn<Paid>(codes.map((code) => code.code), (part, from, to) => db.from("orders").select("discount_code, amount_total, discount_amount, currency, refunded_amount")
      .eq("store_id", storeId).in("discount_code", part).order("id").range(from, to), failed),
    readAllIn<Sale>(codes.flatMap((code) => code.sale_id ?? []), (part, from, to) => db.from("sales").select("*").eq("store_id", storeId).in("id", part).order("id").range(from, to), failed),
  ]);
  const stats = new Map<string, CodeStats>(), sales = new Map(linked.map((sale) => [sale.id, sale]));
  for (const order of orders) {
    const entry = stats.get(order.discount_code) ?? { orders: 0, revenue: 0, discounted: 0, currency: order.currency };
    entry.orders += 1;
    entry.revenue += Math.max(0, (order.amount_total ?? 0) - (order.refunded_amount ?? 0));
    entry.discounted += order.discount_amount ?? 0;
    stats.set(order.discount_code, entry);
  }
  return codes.map((code) => {
    const entry = stats.get(code.code) ?? { orders: 0, revenue: 0, discounted: 0, currency: null };
    return { ...code, stats: entry, usable: codeUsable(code, entry.orders), state: codeState(code, entry.orders, code.sale_id ? sales.get(code.sale_id) : null) };
  });
}

type CreateInput = Record<string, unknown>;

/** `kind` percent or amount, `value` in percent or whole currency units. */
export function parseOffer(body: CreateInput) {
  const value = Number(body.value);
  if (body.kind !== "amount") {
    if (!Number.isInteger(value) || value < 1 || value > 90) throw new HttpError(400, "Choose a percentage from 1 to 90.");
    return { percent_off: value, amount_off: null, currency: null };
  }
  if (!Number.isFinite(value) || value <= 0 || value > 1000) throw new HttpError(400, "Choose an amount between 0.01 and 1,000.");
  return { percent_off: null, amount_off: Math.round(value * 100), currency: body.currency === "gbp" ? "gbp" : "usd" };
}

export async function createDiscountCode(body: CreateInput, storeId = STORE_ID): Promise<DiscountCodeRow> {
  const code = normalizeCode(body.code);
  const problem = codeProblem(code);
  if (problem) throw new HttpError(400, problem);
  const { percent_off: percentOff, amount_off: amountOff, currency } = parseOffer(body);
  const maxRedemptions = body.maxRedemptions === null || body.maxRedemptions === undefined || body.maxRedemptions === "" ? null : Number(body.maxRedemptions);
  if (maxRedemptions !== null && (!Number.isInteger(maxRedemptions) || maxRedemptions < 1 || maxRedemptions > 100_000)) throw new HttpError(400, "Uses must be a whole number from 1.");
  let expiresAt: Date | null = null;
  if (typeof body.expiresAt === "string" && body.expiresAt) {
    // A date means "until the end of that day" (UTC), so a code labelled for the 30th works all day on the 30th.
    expiresAt = /^\d{4}-\d{2}-\d{2}$/.test(body.expiresAt) ? new Date(`${body.expiresAt}T23:59:59Z`) : new Date(body.expiresAt);
    if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() < Date.now() + 60_000) throw new HttpError(400, "Pick an end date in the future.");
  }
  const label = typeof body.label === "string" && body.label.trim() ? body.label.trim().slice(0, 80) : null;

  const db = getSupabase();
  const { data: taken } = await db.from("discount_codes").select("id").eq("store_id", storeId).eq("code", code).maybeSingle();
  if (taken) throw new HttpError(409, `${code} already exists. Pick another code.`);

  if (body.scope && body.scope !== "all") {
    const { scope, storefront_id, collection_id, product_ids } = await parseScope(body, storeId);
    const { data, error } = await db.from("discount_codes").insert({
      store_id: storeId, code, percent_off: percentOff, amount_off: amountOff, currency, max_redemptions: maxRedemptions,
      expires_at: expiresAt?.toISOString() ?? null, label, scope, storefront_id, collection_id, product_ids, stripe_coupon_id: null, stripe_promotion_code_id: null, stripe_account_id: null, livemode: stripeLivemode(),
    }).select("*").single();
    if (error || !data) throw new HttpError(500, "Could not save the code. Please try again.");
    return { ...(data as DiscountCode), stats: { orders: 0, revenue: 0, discounted: 0, currency: null }, usable: true, state: "Live" };
  }

  const context = await paymentContext(storeId);
  const options = stripeOptions(context);
  const stripe = getStripe();
  const metadata = { app: "veilcode-store", store_id: storeId, code };
  let coupon: Stripe.Coupon; let promotion: Stripe.PromotionCode;
  try {
    coupon = await stripe.coupons.create({
      duration: "once", name: code, metadata,
      ...(percentOff ? { percent_off: percentOff } : { amount_off: amountOff!, currency: currency! }),
    }, options);
    promotion = await stripe.promotionCodes.create({
      promotion: { type: "coupon", coupon: coupon.id }, code, metadata,
      ...(maxRedemptions ? { max_redemptions: maxRedemptions } : {}),
      ...(expiresAt ? { expires_at: Math.floor(expiresAt.getTime() / 1000) } : {}),
    }, options);
  } catch (error) {
    const message = (error as { code?: string; message?: string }).code === "resource_already_exists"
      ? `${code} already exists in Stripe. Pick another code.` : "Stripe couldn't create the code. Please try again.";
    throw new HttpError(502, message);
  }
  const { data, error } = await db.from("discount_codes").insert({
    store_id: storeId, code, percent_off: percentOff, amount_off: amountOff, currency, max_redemptions: maxRedemptions,
    expires_at: expiresAt?.toISOString() ?? null, label, stripe_coupon_id: coupon.id, stripe_promotion_code_id: promotion.id,
    stripe_account_id: context.accountId, livemode: context.livemode,
  }).select("*").single();
  if (error || !data) {
    // Never leave a live code in Stripe that the store can't see or switch off.
    await stripe.promotionCodes.update(promotion.id, { active: false }, options).catch(() => {});
    throw new HttpError(500, "Could not save the code. Please try again.");
  }
  return { ...(data as DiscountCode), stats: { orders: 0, revenue: 0, discounted: 0, currency: null }, usable: true, state: "Live" };
}

async function ownCode(id: unknown, storeId: string) {
  if (typeof id !== "string") throw new HttpError(400, "Choose a code.");
  const { data, error } = await getSupabase().from("discount_codes").select("*").eq("store_id", storeId).eq("id", id).maybeSingle();
  if (error) throw new HttpError(503, "Discount codes are temporarily unavailable.");
  if (!data) throw new HttpError(404, "That code no longer exists.");
  return data as DiscountCode;
}

/** Pause or resume a code. Stripe is updated first, so the switch is real before the admin shows it. */
export async function setDiscountCodeActive(body: CreateInput, storeId = STORE_ID): Promise<DiscountCode> {
  const code = await ownCode(body.id, storeId);
  if (code.sale_id) throw new HttpError(409, `${code.code} belongs to a sale. Start or stop the sale instead.`);
  if (!code.stripe_promotion_code_id) {
    const { data, error } = await getSupabase().from("discount_codes").update({ active: body.active === true, updated_at: new Date().toISOString() })
      .eq("id", code.id).eq("store_id", storeId).select("*").single();
    if (error || !data) throw new HttpError(500, "Could not save the change.");
    if (body.active !== true) await closeCheckouts(storeId, code.code);
    return data as DiscountCode;
  }
  if (storeId !== STORE_ID && !code.stripe_account_id) throw new HttpError(409, "This code has no merchant payment account.");
  const active = body.active === true;
  try {
    await getStripe().promotionCodes.update(code.stripe_promotion_code_id, { active }, code.stripe_account_id ? { stripeAccount: code.stripe_account_id } : {});
  } catch { throw new HttpError(502, "Stripe couldn't update the code. Please try again."); }
  const { data, error } = await getSupabase().from("discount_codes").update({ active, updated_at: new Date().toISOString() })
    .eq("id", code.id).eq("store_id", storeId).select("*").single();
  if (error || !data) throw new HttpError(500, "Could not save the change.");
  if (!active) await closeCheckouts(storeId, code.code);
  return data as DiscountCode;
}

/** Spent by this order, or still waiting for the webhook to take it off the card (lib/gift-cards.ts). */
async function paidByGiftCard(sessionId: string | undefined, promotionId: string) {
  const db = getSupabase();
  if (sessionId) {
    const { data } = await db.from("gift_card_redemptions").select("id").eq("stripe_session_id", sessionId).maybeSingle();
    if (data) return true;
  }
  const { data } = await db.from("gift_cards").select("id").eq("stripe_promotion_code_id", promotionId).maybeSingle();
  return !!data;
}

/** What a completed Checkout Session saved, and the store's code for it, for the order record. */
export async function discountFromSession(session: Pick<Stripe.Checkout.Session, "discounts" | "total_details"> & { id?: string; metadata?: Stripe.Metadata | null }, storeId = STORE_ID, accountId: string | null = null) {
  const amount = session.total_details?.amount_discount ?? 0;
  const promotion = session.discounts?.find((entry) => entry.promotion_code)?.promotion_code;
  const promotionId = typeof promotion === "string" ? promotion : promotion?.id ?? null;
  if (!amount && !promotionId) return { discountCode: null, discountAmount: null };
  // A code PodStore checked in the bag: named on the checkout it was used for (lib/cart-checkout.ts).
  const typed = session.metadata?.discount_code || null;
  let code: string | null = promotionId ? null : typed;
  if (promotionId) {
    let query = getSupabase().from("discount_codes").select("code").eq("store_id", storeId).eq("stripe_promotion_code_id", promotionId);
    query = accountId ? query.eq("stripe_account_id", accountId) : query.is("stripe_account_id", null);
    const { data } = await query.maybeSingle();
    code = (data as { code: string } | null)?.code ?? null;
    // A gift card pays for the order; it isn't a discount. Its own code is worth money, so it is never saved here.
    if (!code && await paidByGiftCard(session.id, promotionId)) code = GIFT_CARD_PAYMENT;
    code ??= typeof promotion === "object" && promotion ? promotion.code : typed;
  }
  return { discountCode: code, discountAmount: amount || null };
}
