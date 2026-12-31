import "server-only";
import { createHash } from "node:crypto";
import type Stripe from "stripe";
import { Resend } from "resend";
import { getSupabase } from "./supabase";
import { getStripe } from "./stripe";
import { getDeployment, getEnv } from "./env";
import { emailAllowed } from "./deployment-rules";
import { HttpError } from "./http";
import { getStore } from "./catalog";
import { senderName } from "./physical-email";
import { paymentContext, stripeOptions } from "./payment-connections";
import { publishedSite } from "./storefronts";
import { publicSiteUrl } from "./site-domains";
import { createBrandedSession } from "./checkout-branding";
import { siteIconSource } from "./site-icons";
import { STORE_UUID } from "./storefront-paths";
import { validEmail } from "./subscribers";
import type { PaymentConnection } from "./payment.types";
import { emailButton } from "./email-button";
import { ORDERS_EMAIL, SUPPORT_EMAIL } from "./platform-email";

// Gift cards. Each live card is a single-use Stripe promotion code worth the card's balance, in the
// account that takes the store's payments, so shoppers type it at the normal checkout like any code.
// When an order spends part of a card, the same code is issued again for what's left (lib/stripe-
// webhook.ts calls recordGiftCardRedemption), so the shopper keeps one code until the balance runs out.
// Cards come from two places: a shopper buying one on a storefront's /gift-card page (issued once
// Stripe confirms payment, then emailed to the recipient), or the owner issuing one in the dashboard.
// Note that a Stripe code takes money off products only, not shipping.

export const GIFT_CARD_APP = "podstore-gift-card";
export type GiftCard = {
  id: string; store_id: string; storefront_id: string | null; code: string | null;
  initial_amount: number; balance: number; currency: "usd" | "gbp";
  status: "pending" | "active" | "used" | "disabled"; source: "purchase" | "owner";
  recipient_name: string | null; recipient_email: string | null; sender_name: string | null; message: string | null;
  buyer_email: string | null; note: string | null; stripe_session_id: string | null;
  stripe_coupon_id: string | null; stripe_promotion_code_id: string | null; stripe_account_id: string | null;
  livemode: boolean; issued_at: string | null; created_at: string; updated_at: string;
};

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // No 0/O or 1/I, so codes are easy to read out.
/** A code like GIFT-7KQM-R2XD, derived from the card's id so a retried issue always makes the same one. */
export function giftCode(id: string) {
  const bytes = createHash("sha256").update(`podstore-gift-card:${id}`).digest();
  const chars = [...bytes.subarray(0, 8)].map((b) => ALPHABET[b % ALPHABET.length]).join("");
  return `GIFT-${chars.slice(0, 4)}-${chars.slice(4)}`;
}
export const money = (amount: number, currency: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: amount % 100 ? 2 : 0 }).format(amount / 100);
function escape(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
const clean = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Creates the Stripe coupon and promotion code that make a card spendable. Safe to retry with the same key. */
async function stripeCode(card: Pick<GiftCard, "id" | "currency">, code: string, amount: number, options: Stripe.RequestOptions, key: string, extra: Record<string, string> = {}) {
  const stripe = getStripe();
  const metadata = { app: GIFT_CARD_APP, gift_card_id: card.id, ...extra };
  const coupon = await stripe.coupons.create({ duration: "once", name: "Gift card", amount_off: amount, currency: card.currency, metadata }, { ...options, idempotencyKey: `${key}-coupon` });
  const promotion = await stripe.promotionCodes.create({ promotion: { type: "coupon", coupon: coupon.id }, code, max_redemptions: 1, metadata }, { ...options, idempotencyKey: `${key}-promo` });
  return { coupon, promotion };
}

async function sendGiftEmail(card: GiftCard, storeName: string, shopUrl: string, supportEmail: string | null) {
  const to = card.recipient_email;
  if (!to || !card.code) return;
  const deployment = getDeployment();
  if (!deployment.production && !emailAllowed(to, deployment.emailAllowlist)) {
    console.warn("Non-production email blocked: recipient is not on EMAIL_ALLOWLIST");
    return;
  }
  const from = card.sender_name || storeName;
  const value = money(card.balance, card.currency);
  const subject = `${card.sender_name ? `${card.sender_name} sent you` : "You've received"} a ${value} gift card for ${storeName}`;
  const html = `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#171717;max-width:560px">
<p>Hi${card.recipient_name ? ` ${escape(card.recipient_name)}` : ""},</p>
<p><strong>${escape(from)}</strong> sent you a <strong>${escape(value)}</strong> gift card for ${escape(storeName)}.</p>
${card.message ? `<blockquote style="margin:16px 0;padding:12px 16px;border-left:3px solid #171717;background:#f6f6f6">${escape(card.message)}</blockquote>` : ""}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:24px 0;background:#172541;color:#fff;border-radius:16px">
<tr><td style="padding:24px 24px 12px"><strong style="font-size:16px">${escape(storeName)}</strong><br><span style="color:#d4def6;font-size:13px">Digital gift card</span></td></tr>
<tr><td style="padding:0 24px 20px;font-size:38px;line-height:1.2;font-weight:bold">${escape(value)}</td></tr>
<tr><td style="padding:16px 24px 22px;border-top:1px solid #506383"><span style="color:#d4def6;font-size:13px">Redemption code</span><br><strong style="font: bold 20px monospace;color:#fff;overflow-wrap:anywhere">${escape(card.code)}</strong></td></tr>
</table>
<p>Type the code in the promotion code box at checkout. Any remaining balance stays on this gift card.</p>
${emailButton("Start shopping", shopUrl)}
</div>`;
  const text = `Hi${card.recipient_name ? ` ${card.recipient_name}` : ""},

${from} sent you a ${value} gift card for ${storeName}.
${card.message ? `\n"${card.message}"\n` : ""}
Your gift card code: ${card.code}

Type the code in the promotion code box at checkout. Whatever you don't spend stays on the same code for next time.

Start shopping: ${shopUrl}`;
  const { error } = await new Resend(getEnv().RESEND_API_KEY).emails.send({
    from: `${senderName(storeName)} <${ORDERS_EMAIL}>`, replyTo: supportEmail || SUPPORT_EMAIL, to,
    subject: deployment.production ? subject : `[${deployment.env === "preview" ? "Preview" : "Dev"}] ${subject}`, html, text,
  }, { idempotencyKey: `gift-card-${card.id}`, signal: AbortSignal.timeout(15_000) });
  if (error) throw new Error("Gift card email could not be sent");
}

async function shopUrl(card: Pick<GiftCard, "store_id" | "storefront_id">) {
  return card.storefront_id ? publicSiteUrl(card.store_id, card.storefront_id) : `${getEnv().APP_URL.replace(/\/$/, "")}/shops/${card.store_id}`;
}

export async function listGiftCards(storeId: string): Promise<GiftCard[]> {
  const { data, error } = await getSupabase().from("gift_cards").select("*").eq("store_id", storeId).in("status", ["active", "used", "disabled"])
    .order("created_at", { ascending: false }).limit(500);
  if (error) throw new HttpError(503, "Gift cards are temporarily unavailable.");
  return (data ?? []) as GiftCard[];
}

/** The owner issues a card directly: a giveaway, an apology, a prize. Optionally emailed to the recipient. */
export async function issueOwnerGiftCard(body: Record<string, unknown>, storeId: string) {
  const amount = Math.round(Number(body.amount) * 100);
  if (!Number.isInteger(amount) || amount < 100 || amount > 100_000) throw new HttpError(400, "Choose an amount from 1 to 1,000.");
  const currency = body.currency === "gbp" ? "gbp" : "usd";
  const recipientEmail = clean(body.recipientEmail, 254).toLowerCase() || null;
  if (recipientEmail && !validEmail(recipientEmail)) throw new HttpError(400, "Check the recipient's email address.");
  const context = await paymentContext(storeId);
  const db = getSupabase();
  const { data, error } = await db.from("gift_cards").insert({
    store_id: storeId, initial_amount: amount, balance: amount, currency, status: "pending", source: "owner",
    recipient_name: clean(body.recipientName, 80) || null, recipient_email: recipientEmail, message: clean(body.message, 500) || null,
    note: clean(body.note, 120) || null, stripe_account_id: context.accountId, livemode: context.livemode,
  }).select("*").single();
  if (error || !data) throw new HttpError(503, "The gift card could not be created.");
  const card = data as GiftCard;
  const code = giftCode(card.id);
  let created;
  try { created = await stripeCode(card, code, amount, stripeOptions(context), `gift-${card.id}`); }
  catch {
    await db.from("gift_cards").delete().eq("id", card.id).eq("status", "pending");
    throw new HttpError(502, "Stripe couldn't create the gift card. Please try again.");
  }
  const { data: issued, error: issueError } = await db.from("gift_cards").update({
    code, status: "active", stripe_coupon_id: created.coupon.id, stripe_promotion_code_id: created.promotion.id,
    issued_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }).eq("id", card.id).select("*").single();
  if (issueError || !issued) throw new HttpError(500, "The gift card was made in Stripe but couldn't be saved. Please contact support.");
  const store = await getStore(storeId);
  if (recipientEmail && body.sendEmail !== false) {
    await sendGiftEmail({ ...(issued as GiftCard), sender_name: store.name }, store.name, await shopUrl(card), store.support_email ?? null)
      .catch(() => { throw new HttpError(502, `Gift card ${code} is ready, but the email couldn't be sent. Copy the code and send it yourself.`); });
  }
  return issued as GiftCard;
}

/** Switches a card off (or back on) in Stripe first, so the change is real before the dashboard shows it. */
export async function setGiftCardActive(id: unknown, active: unknown, storeId: string) {
  if (typeof id !== "string" || !STORE_UUID.test(id)) throw new HttpError(400, "Choose a gift card.");
  const { data } = await getSupabase().from("gift_cards").select("*").eq("id", id).eq("store_id", storeId).maybeSingle();
  const card = data as GiftCard | null;
  if (!card || card.status === "pending" || !card.stripe_promotion_code_id) throw new HttpError(404, "That gift card no longer exists.");
  if (card.status === "used") throw new HttpError(409, "This card has been fully spent.");
  const on = active === true;
  try {
    await getStripe().promotionCodes.update(card.stripe_promotion_code_id, { active: on }, card.stripe_account_id ? { stripeAccount: card.stripe_account_id } : {});
  } catch { throw new HttpError(502, "Stripe couldn't update the gift card. Please try again."); }
  await getSupabase().from("gift_cards").update({ status: on ? "active" : "disabled", updated_at: new Date().toISOString() }).eq("id", card.id).eq("store_id", storeId);
}

/** A shopper buys a card on a storefront: reserves it, then opens Stripe Checkout for its price. */
export async function startGiftCardCheckout(body: Record<string, unknown>) {
  const storeId = body.storeId, storefrontId = body.storefrontId;
  if (typeof storeId !== "string" || !STORE_UUID.test(storeId) || (storefrontId !== undefined && (typeof storefrontId !== "string" || !STORE_UUID.test(storefrontId))))
    throw new HttpError(400, "Refresh the page and try again.");
  await (await import("./billing-access")).requireGrowAccess(storeId);
  const site = await publishedSite(storeId, storefrontId as string | undefined);
  if (site?.checkoutEnabled === false) throw new HttpError(409, "This is a showroom. Checkout is disabled.");
  const settings = site?.giftCards;
  if (!site || !settings?.enabled) throw new HttpError(404, "This store doesn't sell gift cards.");
  const amount = Number(body.amount);
  if (!settings.amounts.includes(amount)) throw new HttpError(400, "Choose one of the gift card amounts.");
  const recipientEmail = clean(body.recipientEmail, 254).toLowerCase();
  if (!validEmail(recipientEmail)) throw new HttpError(400, "Add the email address the gift card should go to.");
  const context = await paymentContext(storeId);
  const db = getSupabase();
  const { data, error } = await db.from("gift_cards").insert({
    store_id: storeId, storefront_id: site.id ?? null, initial_amount: amount, balance: amount, currency: settings.currency === "gbp" ? "gbp" : "usd",
    status: "pending", source: "purchase", recipient_name: clean(body.recipientName, 80) || null, recipient_email: recipientEmail,
    sender_name: clean(body.senderName, 80) || null, message: clean(body.message, 500) || null,
    stripe_account_id: context.accountId, livemode: context.livemode,
  }).select("*").single();
  if (error || !data) throw new HttpError(503, "The gift card couldn't be reserved. Please try again.");
  const card = data as GiftCard;
  const base = await publicSiteUrl(storeId, site.id);
  const session = await createBrandedSession(getStripe(), { name: site.name, ...(site.id ? { icon: { kind: "site" as const, id: site.id, source: siteIconSource(site) } } : {}) }, {
    mode: "payment",
    line_items: [{ quantity: 1, price_data: { currency: settings.currency, unit_amount: amount, product_data: { name: `${site.name} gift card`, description: `${money(amount, settings.currency)} gift card for ${card.recipient_name || recipientEmail}` } } }],
    allow_promotion_codes: false,
    client_reference_id: card.id,
    metadata: { app: GIFT_CARD_APP, gift_card_id: card.id, store_id: storeId },
    success_url: `${base}/gift-card?sent=1`,
    cancel_url: `${base}/gift-card`,
    allowed_payment_method_types: ["card"],
  }, { ...stripeOptions(context), idempotencyKey: `gift-checkout-${card.id}` });
  if (!session.url) throw new HttpError(503, "Secure checkout could not be opened.");
  await db.from("gift_cards").update({ stripe_session_id: session.id }).eq("id", card.id);
  return session.url;
}

/**
 * Stripe confirmed payment for a bought card: issue its code and email it to the recipient. A retried
 * webhook finds the card already issued and stops; Stripe calls are keyed so a half-finished issue
 * completes on the retry without making a second code.
 */
export async function fulfillGiftCardPurchase(session: Stripe.Checkout.Session, connection: PaymentConnection | null) {
  const id = session.metadata?.gift_card_id;
  if (session.metadata?.app !== GIFT_CARD_APP || !id || session.payment_status !== "paid") return false;
  const db = getSupabase();
  const { data } = await db.from("gift_cards").select("*").eq("id", id).maybeSingle();
  const card = data as GiftCard | null;
  if (!card || card.stripe_session_id !== session.id || (connection && card.store_id !== connection.store_id)) {
    console.warn("Gift card payment doesn't match its reservation", { sessionId: session.id });
    return false;
  }
  if (card.status !== "pending") return true;
  if (session.amount_total !== card.initial_amount || session.currency !== card.currency) {
    console.warn("Gift card payment amount doesn't match", { sessionId: session.id });
    return false;
  }
  const code = giftCode(card.id);
  const options = connection ? { stripeAccount: connection.external_account_id } : {};
  const created = await stripeCode(card, code, card.initial_amount, options, `gift-${card.id}`);
  const { data: issued } = await db.from("gift_cards").update({
    code, status: "active", stripe_coupon_id: created.coupon.id, stripe_promotion_code_id: created.promotion.id,
    buyer_email: session.customer_details?.email?.slice(0, 254) ?? null, livemode: session.livemode,
    issued_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }).eq("id", card.id).eq("status", "pending").select("*").maybeSingle();
  if (!issued) return true;
  const store = await getStore(card.store_id);
  await sendGiftEmail(issued as GiftCard, store.name, await shopUrl(card), store.support_email ?? null);
  return true;
}

/**
 * A paid order used a gift card's code: take what it saved off the balance, then issue the same code
 * again for what's left. Every step can be repeated safely (Stripe calls are keyed by the order), and
 * the redemption is only recorded once the new code exists, so a retry finishes a half-done update and
 * a repeat of a finished one changes nothing.
 */
export async function recordGiftCardRedemption(session: Stripe.Checkout.Session, connection: PaymentConnection | null) {
  const promotion = session.discounts?.find((d) => d.promotion_code)?.promotion_code;
  const promotionId = typeof promotion === "string" ? promotion : promotion?.id;
  const spent = session.total_details?.amount_discount ?? 0;
  if (!promotionId || !spent) return false;
  const db = getSupabase();
  const { data: done } = await db.from("gift_card_redemptions").select("id").eq("stripe_session_id", session.id).maybeSingle();
  if (done) return true;
  let query = db.from("gift_cards").select("*").eq("stripe_promotion_code_id", promotionId);
  query = connection ? query.eq("stripe_account_id", connection.external_account_id) : query.is("stripe_account_id", null);
  const { data } = await query.maybeSingle();
  const card = data as GiftCard | null;
  if (!card || !card.code) return false;
  const used = Math.min(spent, card.balance);
  const left = card.balance - used;
  const options = card.stripe_account_id ? { stripeAccount: card.stripe_account_id } : {};
  let next: Awaited<ReturnType<typeof stripeCode>> | null = null;
  if (left > 0) {
    // The used code is spent (one redemption); free its name, then issue the same code for the balance.
    await getStripe().promotionCodes.update(promotionId, { active: false }, options).catch(() => {});
    next = await stripeCode(card, card.code, left, options, `gift-${card.id}-${session.id}`);
    if (card.status === "disabled") await getStripe().promotionCodes.update(next.promotion.id, { active: false }, options).catch(() => {});
  }
  const { error: claimError } = await db.from("gift_card_redemptions").insert({ gift_card_id: card.id, stripe_session_id: session.id, amount: used });
  if (claimError) {
    if (claimError.code === "23505") return true;
    throw new Error("Could not record the gift card redemption");
  }
  const { error } = await db.from("gift_cards").update({
    balance: left,
    status: left ? (card.status === "disabled" ? "disabled" : "active") : "used",
    ...(next ? { stripe_coupon_id: next.coupon.id, stripe_promotion_code_id: next.promotion.id } : {}),
    updated_at: new Date().toISOString(),
  }).eq("id", card.id);
  if (error) throw new Error("Could not update the gift card balance");
  return true;
}

/**
 * A refunded order had spent a gift card: put that amount back, on the same code. Safe to repeat: the card's
 * Stripe code names the order it was topped up for, and the record of the spending is removed last.
 */
export async function restoreGiftCard(sessionId: string) {
  const db = getSupabase();
  const { data: redemption, error: readError } = await db.from("gift_card_redemptions").select("id, gift_card_id, amount").eq("stripe_session_id", sessionId).maybeSingle();
  if (readError) throw new Error("Could not check the gift card");
  const spent = redemption as { id: string; gift_card_id: string; amount: number } | null;
  if (!spent) return 0;
  const { data, error: cardError } = await db.from("gift_cards").select("*").eq("id", spent.gift_card_id).maybeSingle();
  const card = data as GiftCard | null;
  if (cardError || !card?.code || !card.stripe_promotion_code_id) throw new Error("Could not load the gift card");
  const stripe = getStripe();
  const options = card.stripe_account_id ? { stripeAccount: card.stripe_account_id } : {};
  const current = await stripe.promotionCodes.retrieve(card.stripe_promotion_code_id, {}, options);
  if (current.metadata?.restored_session !== sessionId) {
    const balance = card.balance + spent.amount;
    // Two codes can't share a name while both work, so the old one is switched off first.
    if (current.active) await stripe.promotionCodes.update(current.id, { active: false }, options);
    const next = await stripeCode(card, card.code, balance, options, `gift-${card.id}-restore-${sessionId}-${current.id}`, { restored_session: sessionId });
    if (card.status === "disabled") await stripe.promotionCodes.update(next.promotion.id, { active: false }, options);
    // Only over the balance just read: an order spending the card at this moment makes this try again.
    const { data: saved, error } = await db.from("gift_cards").update({
      balance, status: card.status === "disabled" ? "disabled" : "active",
      stripe_coupon_id: next.coupon.id, stripe_promotion_code_id: next.promotion.id, updated_at: new Date().toISOString(),
    }).eq("id", card.id).eq("stripe_promotion_code_id", card.stripe_promotion_code_id).select("id").maybeSingle();
    if (error || !saved) {
      await stripe.promotionCodes.update(next.promotion.id, { active: false }, options).catch(() => {});
      throw new Error("Could not update the gift card balance");
    }
  }
  const { error } = await db.from("gift_card_redemptions").delete().eq("id", spent.id);
  if (error) throw new Error("Could not finish the gift card refund");
  return spent.amount;
}
