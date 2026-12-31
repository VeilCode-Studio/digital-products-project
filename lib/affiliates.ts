import "server-only";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { appInstalled } from "./workspace-apps";
import { parseTarget } from "./link-destinations";
import { normalizeSlug, SLUG_PATTERN } from "./short-link-rules";
import type { Affiliate, Order } from "./database.types";

// Affiliates (/admin/affiliates): a creator gets their own link, /via/<code>. Visiting it sets a
// first-party cookie for 30 days and lands them on the product, collection or storefront the owner chose.
// Any checkout started while the cookie is set is tagged with the code, so paid orders
// and the commission they earn (on goods, after discounts and refunds) can be credited to that creator. The owner pays creators themselves and
// records each payout here, so the page shows what is still owed.

export type { Affiliate };
export const AFFILIATE_COOKIE = "pod_via";
export const AFFILIATE_COOKIE_DAYS = 30;

export type AffiliateStats = { orders: number; revenue: number; commission: number; currency: string | null };
export type AffiliateRow = Affiliate & { stats: AffiliateStats; owed: number };

/** Lowercase letters and digits with single hyphens, 3 to 32 characters. */
export function normalizeCode(value: unknown) {
  return typeof value === "string" ? normalizeSlug(value) : "";
}
export function codeProblem(code: string) {
  if (code.length < 3) return "Use at least 3 letters or numbers.";
  if (code.length > 32) return "Keep it to 32 characters or fewer.";
  if (!SLUG_PATTERN.test(code)) return "Use lowercase letters and numbers, with single hyphens between words.";
  return null;
}
type Earned = Pick<Order, "amount_total" | "tax_amount" | "refunded_amount"> & { physical_snapshot?: Order["physical_snapshot"] };
/**
 * What a creator's commission is worked out on: the goods in an order, after discounts and refunds. Delivery and
 * sales tax aren't theirs or the store's to share. A gift card is a way of paying, so what it paid counts.
 */
export function goodsSold(order: Earned, giftCard = 0) {
  const goods = (order.amount_total ?? 0) + giftCard - (order.physical_snapshot?.shipping?.amount ?? 0) - (order.tax_amount ?? 0);
  // Refunds come off the goods first: PodStore isn't told which part of an order a refund was for.
  return Math.max(0, goods - (order.refunded_amount ?? 0));
}
/** Commission on goods worth this much, in the order's smallest currency unit. */
export const commissionOn = (goods: number, percent: number) => Math.round((goods * percent) / 100);

/** The affiliate a visitor arrived through, from the cookie set by /via/<code>. */
export function affiliateFromCookie(header: string | null) {
  const match = header?.match(new RegExp(`(?:^|;\\s*)${AFFILIATE_COOKIE}=([a-z0-9-]{3,32})(?:;|$)`));
  return match && SLUG_PATTERN.test(match[1]) ? match[1] : null;
}

/** The creator behind a code, paused or not. */
export async function findAffiliateByCode(code: string): Promise<Affiliate | null> {
  if (codeProblem(code)) return null;
  const { data, error } = await getSupabase().from("affiliates").select("*").eq("code", code).maybeSingle();
  if (error) throw new Error("Could not look up the affiliate");
  return (data as Affiliate | null) ?? null;
}

/** A creator who earns credit for visits and sales: live, in a workspace with the Affiliates app installed. */
export async function findActiveAffiliate(code: string): Promise<Affiliate | null> {
  const affiliate = await findAffiliateByCode(code);
  // A workspace that removed the app keeps its creators, but new visits and sales aren't credited.
  return affiliate?.active && (await appInstalled(affiliate.store_id, "affiliates")) ? affiliate : null;
}

/** Adds the creator's code to the page their link opens, which remembers it for 30 days. */
export function affiliateParams(affiliate: Pick<Affiliate, "code">, landing: URL) {
  for (const [key, value] of Object.entries({ utm_source: "affiliate", utm_medium: "referral", utm_campaign: affiliate.code, via: affiliate.code })) landing.searchParams.set(key, value);
}

export async function recordAffiliateClick(id: string) {
  const { error } = await getSupabase().rpc("record_affiliate_click", { p_affiliate_id: id });
  if (error) console.error("Affiliate click not recorded", error.message?.slice(0, 200) ?? "");
}

/**
 * Tags a checkout with the affiliate in the shopper's cookie. Only a live affiliate of the same store
 * counts, and a checkout keeps the first affiliate it was tagged with.
 */
export async function tagCheckoutAffiliate(checkoutId: unknown, cookieHeader: string | null) {
  const code = affiliateFromCookie(cookieHeader);
  if (!code || typeof checkoutId !== "string") return;
  try {
    const affiliate = await findActiveAffiliate(code);
    if (!affiliate) return;
    await getSupabase().from("checkouts").update({ affiliate_code: affiliate.code })
      .eq("id", checkoutId).eq("store_id", affiliate.store_id).is("affiliate_code", null);
  } catch (error) {
    // Attribution never blocks a sale.
    console.error("Affiliate attribution skipped", error instanceof Error ? error.message.slice(0, 200) : "");
  }
}

export async function listAffiliates(storeId: string): Promise<AffiliateRow[]> {
  const db = getSupabase();
  const { data, error } = await db.from("affiliates").select("*").eq("store_id", storeId).order("created_at", { ascending: false });
  if (error) throw new HttpError(503, "Affiliates are temporarily unavailable.");
  const affiliates = (data ?? []) as Affiliate[];
  const stats = new Map<string, AffiliateStats>(affiliates.map((a) => [a.code, { orders: 0, revenue: 0, commission: 0, currency: null }]));
  if (affiliates.length) {
    const { data: checkouts, error: checkoutError } = await db.from("checkouts").select("affiliate_code, stripe_session_id")
      .eq("store_id", storeId).in("affiliate_code", affiliates.map((a) => a.code)).not("stripe_session_id", "is", null).limit(10_000);
    if (checkoutError) throw new HttpError(503, "Affiliate sales are temporarily unavailable.");
    const sessionToCode = new Map(((checkouts ?? []) as { affiliate_code: string; stripe_session_id: string }[]).map((row) => [row.stripe_session_id, row.affiliate_code]));
    const percent = new Map(affiliates.map((a) => [a.code, a.commission_percent]));
    const sessions = [...sessionToCode.keys()];
    for (let start = 0; start < sessions.length; start += 200) {
      const part = sessions.slice(start, start + 200);
      const [{ data: orders, error: orderError }, { data: spent, error: spentError }] = await Promise.all([
        db.from("orders").select("stripe_session_id, amount_total, tax_amount, refunded_amount, currency, physical_snapshot").eq("store_id", storeId).in("stripe_session_id", part),
        // Money put back on a gift card is no longer listed here (lib/gift-cards.ts), so a refunded order earns nothing.
        db.from("gift_card_redemptions").select("stripe_session_id, amount").in("stripe_session_id", part),
      ]);
      const giftCards = new Map(((spent ?? []) as { stripe_session_id: string; amount: number }[]).map((row) => [row.stripe_session_id, row.amount]));
      if (orderError || spentError) throw new HttpError(503, "Affiliate sales are temporarily unavailable.");
      for (const order of (orders ?? []) as (Earned & { stripe_session_id: string; currency: string | null })[]) {
        const code = sessionToCode.get(order.stripe_session_id) ?? "";
        const entry = stats.get(code);
        if (!entry || (entry.currency && entry.currency !== order.currency)) continue;
        entry.currency = order.currency;
        entry.orders += 1;
        const goods = goodsSold(order, giftCards.get(order.stripe_session_id));
        entry.revenue += goods;
        entry.commission += commissionOn(goods, percent.get(code) ?? 0);
      }
    }
  }
  return affiliates.map((a) => {
    const entry = stats.get(a.code)!;
    return { ...a, stats: entry, owed: Math.max(0, entry.commission - a.paid_out) };
  });
}

async function findAffiliate(id: unknown, storeId: string) {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, "Choose an affiliate.");
  const { data, error } = await getSupabase().from("affiliates").select("*").eq("id", id).eq("store_id", storeId).maybeSingle();
  if (error) throw new HttpError(503, "Affiliates are temporarily unavailable.");
  if (!data) throw new HttpError(404, "That affiliate no longer exists.");
  return data as Affiliate;
}

export async function createAffiliate(body: Record<string, unknown>, storeId: string) {
  const name = typeof body.name === "string" ? body.name.replace(/\s+/g, " ").trim() : "";
  if (!name || name.length > 80) throw new HttpError(400, "Add the creator's name (up to 80 characters).");
  const email = typeof body.email === "string" && body.email.trim() ? body.email.trim().toLowerCase() : null;
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw new HttpError(400, "That email address doesn't look right.");
  const percent = Number(body.commissionPercent);
  if (!Number.isInteger(percent) || percent < 1 || percent > 90) throw new HttpError(400, "Choose a commission from 1% to 90%.");
  const code = normalizeCode(body.code || name);
  const problem = codeProblem(code);
  if (problem) throw new HttpError(400, problem);
  const { sale_id, ...target } = await parseTarget(body.destination, storeId);
  // A sale ends; a creator's link stays up for as long as their video does.
  if (sale_id) throw new HttpError(400, "Choose a storefront, a collection or a product.");
  const { data, error } = await getSupabase().from("affiliates").insert({
    store_id: storeId, code, name, email, commission_percent: percent, ...target,
  }).select("*").single();
  if (error?.code === "23505") throw new HttpError(409, `The code "${code}" is already taken. Try another.`);
  if (error || !data) throw new HttpError(503, "The affiliate could not be added.");
  return data as Affiliate;
}

export async function setAffiliateActive(id: unknown, active: unknown, storeId: string) {
  const affiliate = await findAffiliate(id, storeId);
  const { error } = await getSupabase().from("affiliates").update({ active: active === true, updated_at: new Date().toISOString() })
    .eq("id", affiliate.id).eq("store_id", storeId);
  if (error) throw new HttpError(503, "The affiliate could not be updated.");
}

/** Records that everything owed so far has been paid, using the commission worked out right now. */
export async function recordAffiliatePayout(id: unknown, storeId: string) {
  const affiliate = await findAffiliate(id, storeId);
  const row = (await listAffiliates(storeId)).find((a) => a.id === affiliate.id);
  if (!row || row.owed <= 0) throw new HttpError(409, "Nothing is owed to this affiliate right now.");
  const { error } = await getSupabase().from("affiliates").update({ paid_out: row.stats.commission, updated_at: new Date().toISOString() })
    .eq("id", affiliate.id).eq("store_id", storeId).eq("paid_out", affiliate.paid_out);
  if (error) throw new HttpError(503, "The payout could not be recorded.");
  return { paid: row.owed, currency: row.stats.currency };
}
