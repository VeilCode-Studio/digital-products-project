import "server-only";
import { getSupabase } from "./supabase";
import { getStripe } from "./stripe";
import { HttpError } from "./http";
import { PLANS } from "./billing-plans";
import { requirePlatformAdmin } from "./platform-admin";

/** Partner price: Grow, monthly, $0.50. Granted per account email from Platform controls. */
export const PARTNER_PRICE = 50;
export const PARTNER_DISCOUNT = PLANS.grow.month - PARTNER_PRICE;
const COUPON_ID = "partner-grow-050";
const clean = (value: unknown) => String(value ?? "").trim().toLowerCase();

export async function isPartnerEmail(email: string | null | undefined, confirmed: boolean) {
  const value = clean(email);
  if (!value || !confirmed) return false;
  const { data } = await getSupabase().from("billing_partners").select("email").eq("email", value).maybeSingle();
  return !!data;
}
export async function listPartners() {
  await requirePlatformAdmin();
  const { data, error } = await getSupabase().from("billing_partners").select("*").order("created_at", { ascending: false });
  if (error) throw new HttpError(503, "Partners could not be loaded.");
  return data ?? [];
}
export async function addPartner(body: Record<string, unknown>) {
  await requirePlatformAdmin();
  const email = clean(body.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new HttpError(400, "Enter a valid email address.");
  const { error } = await getSupabase().from("billing_partners").upsert({ email, note: String(body.note ?? "").trim().slice(0, 200) }, { onConflict: "email" });
  if (error) throw new HttpError(503, "Partner could not be saved.");
  return listPartners();
}
export async function removePartner(body: Record<string, unknown>) {
  await requirePlatformAdmin();
  const { error } = await getSupabase().from("billing_partners").delete().eq("email", clean(body.email));
  if (error) throw new HttpError(503, "Partner could not be removed.");
  return listPartners();
}
/** The $38.50-off-forever coupon, created in the current Stripe mode the first time it's needed. */
export async function partnerCoupon(livemode: boolean) {
  const stripe = getStripe();
  let coupon;
  try { coupon = await stripe.coupons.retrieve(COUPON_ID); }
  catch (error) {
    if ((error as { statusCode?: number }).statusCode !== 404) throw new HttpError(503, "The partner price is temporarily unavailable.");
    coupon = await stripe.coupons.create({ id: COUPON_ID, name: "Partner price", amount_off: PARTNER_DISCOUNT, currency: "usd", duration: "forever" });
  }
  if (!coupon.valid || coupon.livemode !== livemode || coupon.currency !== "usd" || coupon.amount_off !== PARTNER_DISCOUNT || coupon.duration !== "forever")
    throw new HttpError(503, "The partner price is not configured correctly.");
  return coupon.id;
}
