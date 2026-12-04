import "server-only";
import { getStore } from "./catalog";
import { senderName } from "./physical-email";
import { randomBytes } from "node:crypto";
import { Resend } from "resend";
import { getSupabase } from "./supabase";
import { getDeployment, getEnv } from "./env";
import { emailAllowed } from "./deployment-rules";
import { HttpError } from "./http";
import { STORE_ID } from "./store-config";
import { hashToken, issueToken, MAX_DOWNLOADS, TOKEN_LIFETIME_DAYS } from "./tokens";
import type { CatalogProduct } from "./catalog.types";

// The email list. A visitor leaves an email for a free download the owner picks (stores.gift_product_id);
// the download link arrives by email, so every address on the list is real. Marketing emails are a
// separate, unticked choice, saved with the exact words shown and the time, so the list only ever
// contains people who asked to hear more, and each of them can unsubscribe with one click.

export const CONSENT_TEXT = "Email me when there are new products and offers. Unsubscribe any time.";
/** A second request for the same address within this window doesn't send another email. */
export const RESEND_COOLDOWN_MS = 10 * 60_000;

export type Subscriber = {
  id: string; store_id: string; email: string; marketing_consent: boolean; consent_text: string | null; consented_at: string | null;
  source: "free-download" | "manual" | "newsletter"; gift_product_id: string | null; download_token_hash: string | null; download_count: number;
  token_expires_at: string | null; unsubscribe_token: string; unsubscribed_at: string | null; last_sent_at: string | null;
  /** A pending newsletter confirmation (hash only); cleared once confirmed. */
  confirm_token_hash?: string | null; confirm_expires_at?: string | null;
  /** The storefront whose newsletter form they signed up on, which decides their product list. */
  storefront_id?: string | null;
  created_at: string; updated_at: string;
};
export type Gift = { id: string; name: string; shortName: string; tagline: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const validEmail = (value: unknown): value is string => typeof value === "string" && value.length <= 254 && EMAIL.test(value.trim());

function toGift(product: CatalogProduct): Gift {
  return { id: product.id, name: product.name, shortName: product.name.split(":")[0].trim(), tagline: product.tagline };
}

/** The free download on offer, if the owner picked one and its file is uploaded. */
export async function currentGift(storeId = STORE_ID): Promise<Gift | null> {
  const db = getSupabase();
  const { data: store } = await db.from("stores").select("gift_product_id").eq("id", storeId).maybeSingle();
  const giftId = (store as { gift_product_id?: string | null } | null)?.gift_product_id;
  if (!giftId) return null;
  const { data: product } = await db.from("products").select("*").eq("store_id", storeId).eq("id", giftId).maybeSingle();
  const gift = product as CatalogProduct | null;
  return gift && gift.kind === "digital" && gift.storage_path ? toGift(gift) : null;
}

export async function setGift(productId: unknown, storeId = STORE_ID) {
  const db = getSupabase();
  let id: string | null = null;
  if (typeof productId === "string" && productId) {
    const { data } = await db.from("products").select("*").eq("store_id", storeId).eq("id", productId).maybeSingle();
    const product = data as CatalogProduct | null;
    if (!product || product.kind !== "digital") throw new HttpError(400, "Choose one of your digital products.");
    if (!product.storage_path) throw new HttpError(400, "Upload this product's file first, so there's something to send.");
    id = product.id;
  }
  const { error } = await db.from("stores").update({ gift_product_id: id }).eq("id", storeId);
  if (error) throw new HttpError(500, "Could not save the free download.");
  return { giftProductId: id };
}

function buildGiftEmail(gift: Gift, downloadUrl: string, unsubscribeUrl: string | null, seller?: string) {
  const limit = `This link works for ${TOKEN_LIFETIME_DAYS} days and up to ${MAX_DOWNLOADS} downloads.`;
  const footerHtml = unsubscribeUrl ? `<p style="font-size:12px;color:#737373">You asked to hear about new products and offers. <a style="color:#737373" href="${escape(unsubscribeUrl)}">Unsubscribe</a></p>` : "";
  return {
    subject: `Your free download: ${gift.shortName}`,
    html: `<div style="font-family:system-ui,sans-serif;color:#171717;line-height:1.6;max-width:560px">
<p>Here's <strong>${escape(gift.shortName)}</strong>, as promised.</p>
<p><a style="display:inline-block;background:#2B59FF;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:600" href="${escape(downloadUrl)}">Download ${escape(gift.shortName)}</a></p>
<p>${limit}</p>
<p>Questions? Just reply to this email.</p>
<p>${seller ? escape(seller) : "Frank<br>PodStore"}</p>
${footerHtml}
</div>`,
    text: `Here's ${gift.shortName}, as promised.

Download: ${downloadUrl}
${limit}

Questions? Just reply to this email.

${seller || "Frank\nPodStore"}${unsubscribeUrl ? `\n\nYou asked to hear about new products and offers. Unsubscribe: ${unsubscribeUrl}` : ""}`,
  };
}
function escape(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}

export const unsubscribeUrl = (token: string) => {
  const url = new URL("/unsubscribe", getEnv().APP_URL);
  url.searchParams.set("token", token);
  return url.toString();
};

async function sendGiftEmail(subscriber: Subscriber, gift: Gift, token: string) {
  const env = getEnv();
  const deployment = getDeployment();
  if (!deployment.production && !emailAllowed(subscriber.email, deployment.emailAllowlist)) {
    console.warn("Non-production email blocked: recipient is not on EMAIL_ALLOWLIST");
    return false;
  }
  const download = new URL("/api/free-download", env.APP_URL);
  download.searchParams.set("token", token);
  const unsubscribe = subscriber.marketing_consent ? unsubscribeUrl(subscriber.unsubscribe_token) : null;
  const store = subscriber.store_id !== STORE_ID ? await getStore(subscriber.store_id) : null;
  const message = buildGiftEmail(gift, download.toString(), unsubscribe, store?.name);
  const oneClick = new URL("/api/unsubscribe", env.APP_URL);
  oneClick.searchParams.set("token", subscriber.unsubscribe_token);
  const { data, error } = await new Resend(env.RESEND_API_KEY).emails.send({
    from: `${store ? senderName(store.name) : "PodStore"} <orders@mail.veilcode.studio>`, replyTo: store?.support_email || "support@veilcode.studio", to: subscriber.email,
    ...message,
    subject: deployment.production ? message.subject : `[${deployment.env === "preview" ? "Preview" : "Dev"}] ${message.subject}`,
    // One-click unsubscribe (RFC 8058), which Gmail and Yahoo expect from senders of marketing mail.
    ...(unsubscribe ? { headers: { "List-Unsubscribe": `<${oneClick.toString()}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
  }, { idempotencyKey: `gift-${subscriber.id}-${hashToken(token).slice(0, 16)}`, signal: AbortSignal.timeout(15_000) });
  if (error || !data) throw new HttpError(502, "We couldn't send the email just now. Please try again in a minute.");
  return true;
}

/**
 * A visitor asks for the free download. Always answers the same way whether or not the address is
 * already on the list, so the form can't be used to find out who has signed up.
 */
export async function subscribe(body: Record<string, unknown>, storeId = STORE_ID) {
  // A hidden field people never see; bots fill it in. Pretend it worked and do nothing.
  if (typeof body.website === "string" && body.website.trim()) return { ok: true };
  if (!validEmail(body.email)) throw new HttpError(400, "Enter a valid email address.");
  const email = body.email.trim().toLowerCase();
  const marketing = body.marketing === true;
  const gift = await currentGift(storeId);
  if (!gift) throw new HttpError(404, "The free download isn't available right now.");

  const db = getSupabase();
  const now = new Date();
  const { data: found } = await db.from("subscribers").select("*").eq("store_id", storeId).eq("email", email).maybeSingle();
  let subscriber = found as Subscriber | null;
  if (subscriber?.last_sent_at && now.getTime() - Date.parse(subscriber.last_sent_at) < RESEND_COOLDOWN_MS) return { ok: true };

  const token = issueToken();
  const consent = marketing ? { marketing_consent: true, consent_text: CONSENT_TEXT, consented_at: now.toISOString(), unsubscribed_at: null } : {};
  const changes = { gift_product_id: gift.id, download_token_hash: token.hash, download_count: 0, token_expires_at: token.expiresAt, last_sent_at: now.toISOString(), updated_at: now.toISOString(), ...consent };
  if (subscriber) {
    const { data, error } = await db.from("subscribers").update(changes).eq("id", subscriber.id).select("*").single();
    if (error || !data) throw new HttpError(500, "Something went wrong. Please try again.");
    subscriber = data as Subscriber;
  } else {
    const { data, error } = await db.from("subscribers").insert({
      store_id: storeId, email, source: "free-download", unsubscribe_token: randomBytes(24).toString("base64url"), marketing_consent: false, ...changes,
    }).select("*").single();
    if (error || !data) throw new HttpError(500, "Something went wrong. Please try again.");
    subscriber = data as Subscriber;
  }
  try { await sendGiftEmail(subscriber, gift, token.token); }
  catch (error) {
    // Let them try again straight away if the email didn't go.
    await db.from("subscribers").update({ last_sent_at: null }).eq("id", subscriber.id);
    throw error;
  }
  return { ok: true };
}

/** One use of a free download link; null when it's expired, used up or unknown. */
export async function consumeGiftDownload(token: string): Promise<CatalogProduct | null> {
  const { data, error } = await getSupabase().rpc("consume_workspace_gift_download", { p_token_hash: hashToken(token), p_max: MAX_DOWNLOADS });
  if (error) throw new Error("Could not check the download");
  const grant = Array.isArray(data) ? data[0] : data;
  const giftId = grant?.gift_product_id;
  if (!giftId) return null;
  const { data: product } = await getSupabase().from("products").select("*").eq("store_id", grant!.store_id).eq("id", giftId).maybeSingle();
  const gift = product as CatalogProduct | null;
  return gift?.storage_path ? gift : null;
}

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{32,64}$/;

export async function findByUnsubscribeToken(token: unknown): Promise<Subscriber | null> {
  if (typeof token !== "string" || !TOKEN_SHAPE.test(token)) return null;
  const { data } = await getSupabase().from("subscribers").select("*").eq("unsubscribe_token", token).maybeSingle();
  return (data as Subscriber | null) ?? null;
}

/** Stops marketing emails. Idempotent; an unknown token is quietly ignored. */
export async function unsubscribe(token: unknown) {
  const subscriber = await findByUnsubscribeToken(token);
  if (!subscriber) return false;
  if (!subscriber.marketing_consent && subscriber.unsubscribed_at) return true;
  const now = new Date().toISOString();
  const { error } = await getSupabase().from("subscribers").update({ marketing_consent: false, unsubscribed_at: now, updated_at: now }).eq("id", subscriber.id);
  if (error) throw new Error("Could not unsubscribe");
  return true;
}

export type SubscriberSummary = { total: number; consented: number; unsubscribed: number; last7: number };

export async function listSubscribers(storeId = STORE_ID): Promise<{ subscribers: Subscriber[]; summary: SubscriberSummary }> {
  const { data, error } = await getSupabase().from("subscribers").select("*").eq("store_id", storeId).order("created_at", { ascending: false }).limit(5000);
  if (error) throw new HttpError(503, "Subscribers are temporarily unavailable.");
  const subscribers = (data ?? []) as Subscriber[];
  const week = Date.now() - 7 * 86400_000;
  return {
    subscribers,
    summary: {
      total: subscribers.length,
      consented: subscribers.filter((entry) => entry.marketing_consent).length,
      unsubscribed: subscribers.filter((entry) => entry.unsubscribed_at).length,
      last7: subscribers.filter((entry) => Date.parse(entry.created_at) >= week).length,
    },
  };
}

// Newsletter block on a storefront. Double opt-in: the form only emails a confirmation link, and the
// person joins the marketing list (with the exact consent words and time) when they confirm it.

export const NEWSLETTER_CONSENT = "Email me about new products and offers. Unsubscribe any time.";
export const CONFIRM_LIFETIME_DAYS = 7;

function buildConfirmEmail(storeName: string, confirmUrl: string) {
  return {
    subject: `Confirm your subscription to ${storeName}`,
    html: `<div style="font-family:system-ui,sans-serif;color:#171717;line-height:1.6;max-width:560px">
<p>Someone (hopefully you) asked to get emails from <strong>${escape(storeName)}</strong> about new products and offers.</p>
<p><a style="display:inline-block;background:#171717;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:600" href="${escape(confirmUrl)}">Yes, subscribe me</a></p>
<p>This link works for ${CONFIRM_LIFETIME_DAYS} days. If you didn't ask for this, ignore this email and you won't hear from us.</p>
<p>${escape(storeName)}</p>
</div>`,
    text: `Someone (hopefully you) asked to get emails from ${storeName} about new products and offers.

Confirm here: ${confirmUrl}

This link works for ${CONFIRM_LIFETIME_DAYS} days. If you didn't ask for this, ignore this email and you won't hear from us.

${storeName}`,
  };
}

async function sendConfirmEmail(subscriber: Subscriber, token: string) {
  const env = getEnv();
  const deployment = getDeployment();
  if (!deployment.production && !emailAllowed(subscriber.email, deployment.emailAllowlist)) {
    console.warn("Non-production email blocked: recipient is not on EMAIL_ALLOWLIST");
    return false;
  }
  const store = await getStore(subscriber.store_id).catch(() => null);
  const name = store?.name || "PodStore";
  const confirm = new URL("/newsletter/confirm", env.APP_URL);
  confirm.searchParams.set("token", token);
  const message = buildConfirmEmail(name, confirm.toString());
  const { data, error } = await new Resend(env.RESEND_API_KEY).emails.send({
    from: `${senderName(name)} <orders@mail.veilcode.studio>`, replyTo: store?.support_email || "support@veilcode.studio", to: subscriber.email,
    ...message,
    subject: deployment.production ? message.subject : `[${deployment.env === "preview" ? "Preview" : "Dev"}] ${message.subject}`,
  }, { idempotencyKey: `newsletter-${subscriber.id}-${hashToken(token).slice(0, 16)}`, signal: AbortSignal.timeout(15_000) });
  if (error || !data) throw new HttpError(502, "We couldn't send the email just now. Please try again in a minute.");
  return true;
}

/** The storefront a newsletter form sits on, if it is one of this workspace's; anything else is ignored. */
async function signupStorefront(raw: unknown, storeId: string) {
  if (typeof raw !== "string" || !/^[0-9a-f-]{36}$/i.test(raw)) return null;
  const { data } = await getSupabase().from("storefronts").select("id").eq("id", raw.toLowerCase()).eq("store_id", storeId).is("deleted_at", null).maybeSingle();
  return (data as { id: string } | null)?.id ?? null;
}

/**
 * The newsletter form. Answers the same way whether the address is new, pending or already subscribed,
 * so it can't be used to find out who is on a list, and resends wait out the cooldown.
 */
export async function subscribeNewsletter(body: Record<string, unknown>, storeId = STORE_ID) {
  if (typeof body.website === "string" && body.website.trim()) return { ok: true };
  if (!validEmail(body.email)) throw new HttpError(400, "Enter a valid email address.");
  const email = body.email.trim().toLowerCase();
  const db = getSupabase();
  const now = new Date();
  const storefrontId = await signupStorefront(body.storefrontId, storeId);
  const { data: found } = await db.from("subscribers").select("*").eq("store_id", storeId).eq("email", email).maybeSingle();
  let subscriber = found as Subscriber | null;
  // Someone already on the list who signs up on another storefront joins its product list too.
  if (subscriber && storefrontId && !subscriber.storefront_id)
    await db.from("subscribers").update({ storefront_id: storefrontId }).eq("id", subscriber.id).is("storefront_id", null);
  if (subscriber?.marketing_consent) return { ok: true };
  if (subscriber?.last_sent_at && now.getTime() - Date.parse(subscriber.last_sent_at) < RESEND_COOLDOWN_MS) return { ok: true };

  const token = randomBytes(32).toString("base64url");
  const changes = {
    confirm_token_hash: hashToken(token),
    confirm_expires_at: new Date(now.getTime() + CONFIRM_LIFETIME_DAYS * 86400_000).toISOString(),
    last_sent_at: now.toISOString(), updated_at: now.toISOString(),
  };
  if (subscriber) {
    const { data, error } = await db.from("subscribers").update(changes).eq("id", subscriber.id).select("*").single();
    if (error || !data) throw new HttpError(500, "Something went wrong. Please try again.");
    subscriber = data as Subscriber;
  } else {
    const { data, error } = await db.from("subscribers").insert({
      store_id: storeId, email, source: "newsletter", unsubscribe_token: randomBytes(24).toString("base64url"), marketing_consent: false, storefront_id: storefrontId, ...changes,
    }).select("*").single();
    if (error || !data) throw new HttpError(500, "Something went wrong. Please try again.");
    subscriber = data as Subscriber;
  }
  try { await sendConfirmEmail(subscriber, token); }
  catch (error) {
    await db.from("subscribers").update({ last_sent_at: null }).eq("id", subscriber.id);
    throw error;
  }
  return { ok: true };
}

async function pendingConfirmation(token: unknown) {
  if (typeof token !== "string" || !TOKEN_SHAPE.test(token)) return null;
  const { data } = await getSupabase().from("subscribers").select("*").eq("confirm_token_hash", hashToken(token)).maybeSingle();
  const subscriber = data as Subscriber | null;
  if (!subscriber?.confirm_expires_at || Date.parse(subscriber.confirm_expires_at) < Date.now()) return null;
  return subscriber;
}

/** What the confirmation page shows before the person presses the button; null for a bad or old link. */
export async function findNewsletterConfirmation(token: unknown): Promise<{ storeName: string } | null> {
  const subscriber = await pendingConfirmation(token);
  if (!subscriber) return null;
  const store = await getStore(subscriber.store_id).catch(() => null);
  return { storeName: store?.name || "this shop" };
}

/**
 * Confirms a newsletter sign-up. Done with a button press (POST), not by opening the link, so email
 * scanners that open links can't subscribe anyone.
 */
export async function confirmNewsletter(token: unknown): Promise<boolean> {
  const subscriber = await pendingConfirmation(token);
  if (!subscriber) return false;
  const now = new Date().toISOString();
  const { error } = await getSupabase().from("subscribers").update({
    marketing_consent: true, consent_text: NEWSLETTER_CONSENT, consented_at: now, unsubscribed_at: null,
    confirm_token_hash: null, confirm_expires_at: null, updated_at: now,
  }).eq("id", subscriber.id);
  if (error) throw new HttpError(500, "Something went wrong. Please try again.");
  return true;
}
