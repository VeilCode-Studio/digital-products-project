import { readAll } from "./read-all";
import "server-only";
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
import { emailButton } from "./email-button";
import { shopEmail } from "./shop-email";
import { ownStorefront, shopIdentity, type ShopIdentity } from "./shop-identity";
import { buildConfirmEmail } from "./subscription-email";
import { ORDERS_EMAIL, SUPPORT_EMAIL } from "./platform-email";

// The email list. A visitor leaves an email for a free download the owner picks (stores.gift_product_id);
// the download link arrives by email, so every address on the list is real. Marketing emails are a
// separate, unticked choice, saved with the exact words shown and the time, so the list only ever
// contains people who asked to hear more, and each of them can unsubscribe with one click.

export const CONSENT_TEXT = "Email me when there are new products and offers. Unsubscribe any time.";
/** A second request for the same address within this window doesn't send another email. */
export const RESEND_COOLDOWN_MS = 10 * 60_000;

export type Subscriber = {
  id: string; store_id: string; email: string; marketing_consent: boolean; consent_text: string | null; consented_at: string | null;
  source: "free-download" | "manual" | "newsletter" | "popup" | "bag"; gift_product_id: string | null; download_token_hash: string | null; download_count: number;
  token_expires_at: string | null; unsubscribe_token: string; unsubscribed_at: string | null; last_sent_at: string | null;
  /** A pending newsletter confirmation (hash only); cleared once confirmed. */
  confirm_token_hash?: string | null; confirm_expires_at?: string | null;
  /** The storefront whose newsletter form they signed up on, which decides their product list. */
  storefront_id?: string | null;
  created_at: string; updated_at: string;
};
/** Another of the workspace's shops someone already on the list signed up on: pending until confirmed_at. */
export type SubscriberStorefront = {
  subscriber_id: string; storefront_id: string; store_id: string; consent_text: string | null; confirmed_at: string | null;
  confirm_token_hash: string | null; confirm_expires_at: string | null; last_sent_at: string | null; created_at: string;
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

function buildGiftEmail(gift: Gift, downloadUrl: string, unsubscribeUrl: string | null, shop?: ShopIdentity | null) {
  const limit = `This link works for ${TOKEN_LIFETIME_DAYS} days and up to ${MAX_DOWNLOADS} downloads.`;
  const footerHtml = unsubscribeUrl ? `<p style="font-size:12px;color:#737373">You asked to hear about new products and offers. <a style="color:#737373" href="${escape(unsubscribeUrl)}">Unsubscribe</a></p>` : "";
  return {
    subject: `Your free download: ${gift.shortName}`,
    html: shop ? shopEmail(shop, {
      title: `Your free download: ${gift.shortName}`, heading: "Your free download is ready.", preheader: `${gift.shortName} from ${shop.name}`,
      body: `<p style="margin:0 0 20px">Here's <strong>${escape(gift.shortName)}</strong>, as promised.</p>
${emailButton("Download it now", downloadUrl, { color: shop.accent })}
<p style="margin:0;font-size:14px;line-height:22px">${limit}</p>`,
      footer: `Questions? Just reply to this email.${unsubscribeUrl ? `<br>You asked to hear about new products and offers. <a style="color:#6b6b6b" href="${escape(unsubscribeUrl)}">Unsubscribe</a>` : ""}`,
    }) : `<div style="font-family:system-ui,sans-serif;color:#171717;line-height:1.6;max-width:560px">
<p>Here's <strong>${escape(gift.shortName)}</strong>, as promised.</p>
${emailButton(`Download ${gift.shortName}`, downloadUrl)}
<p>${limit}</p>
<p>Questions? Just reply to this email.</p>
<p>Frank<br>PodStore</p>
${footerHtml}
</div>`,
    text: `Here's ${gift.shortName}, as promised.

Download: ${downloadUrl}
${limit}

Questions? Just reply to this email.

${shop?.name || "Frank\nPodStore"}${unsubscribeUrl ? `\n\nYou asked to hear about new products and offers. Unsubscribe: ${unsubscribeUrl}` : ""}`,
  };
}
function escape(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}

/** Always on the platform address, so the link keeps working if a shop later drops its domain. `shop` is who the email is from. */
export const unsubscribeUrl = (token: string, shop?: string | null, sendId?: string) => {
  const url = new URL("/unsubscribe", getEnv().APP_URL);
  url.searchParams.set("token", token);
  if (shop) url.searchParams.set("shop", shop);
  // Which email they left from, for that series' results.
  if (sendId) url.searchParams.set("e", sendId);
  return url.toString();
};

async function sendGiftEmail(subscriber: Subscriber, gift: Gift, token: string, storefrontId: string | null) {
  const env = getEnv();
  const deployment = getDeployment();
  if (!deployment.production && !emailAllowed(subscriber.email, deployment.emailAllowlist)) {
    console.warn("Non-production email blocked: recipient is not on EMAIL_ALLOWLIST");
    return false;
  }
  const download = new URL("/api/free-download", env.APP_URL);
  download.searchParams.set("token", token);
  // From the storefront they asked on, or the workspace; only PodStore's own shop signs as PodStore.
  const shop = storefrontId || subscriber.store_id !== STORE_ID ? await shopIdentity(subscriber.store_id, storefrontId) : null;
  if (shop) download.searchParams.set("shop", shop.id);
  const unsubscribe = subscriber.marketing_consent ? unsubscribeUrl(subscriber.unsubscribe_token, shop?.id) : null;
  const message = buildGiftEmail(gift, download.toString(), unsubscribe, shop);
  const oneClick = new URL("/api/unsubscribe", env.APP_URL);
  oneClick.searchParams.set("token", subscriber.unsubscribe_token);
  const { data, error } = await new Resend(env.RESEND_API_KEY).emails.send({
    from: `${shop ? senderName(shop.name) : "PodStore"} <${ORDERS_EMAIL}>`, replyTo: shop?.supportEmail || SUPPORT_EMAIL, to: subscriber.email,
    ...message,
    subject: deployment.production ? message.subject : `[${deployment.env === "preview" ? "Preview" : "Dev"}] ${message.subject}`,
    // One-click unsubscribe (RFC 8058), which Gmail and Yahoo expect from senders of marketing mail.
    ...(unsubscribe ? { headers: { "List-Unsubscribe": `<${oneClick.toString()}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
  }, { idempotencyKey: `gift-${subscriber.id}-${hashToken(token).slice(0, 16)}`, signal: AbortSignal.timeout(15_000) });
  if (error || !data) throw new HttpError(502, "We couldn't send the email just now. Please try again in a minute.");
  return true;
}

/**
 * The storefront a sign-up belongs to. Until someone agrees to marketing emails it follows the latest shop
 * they signed up on, so they confirm the shop they are looking at; after that it never moves.
 */
function joinsStorefront(subscriber: Subscriber | null, storefrontId: string | null) {
  return storefrontId && !(subscriber?.marketing_consent && subscriber.storefront_id) ? { storefront_id: storefrontId } : {};
}

/** Saves another shop for someone already on the list. */
async function addStorefront(subscriber: Subscriber, storefrontId: string, values: Partial<SubscriberStorefront>) {
  const { error } = await getSupabase().from("subscriber_storefronts")
    .upsert({ subscriber_id: subscriber.id, storefront_id: storefrontId, store_id: subscriber.store_id, ...values }, { onConflict: "subscriber_id,storefront_id" });
  if (error) throw new HttpError(500, "Something went wrong. Please try again.");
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
  const storefrontId = await ownStorefront(body.storefrontId, storeId);
  const joins = joinsStorefront(subscriber, storefrontId);
  const consent = marketing ? { marketing_consent: true, consent_text: CONSENT_TEXT, consented_at: now.toISOString(), unsubscribed_at: null } : {};
  const changes = { gift_product_id: gift.id, download_token_hash: token.hash, download_count: 0, token_expires_at: token.expiresAt, last_sent_at: now.toISOString(), updated_at: now.toISOString(), ...joins, ...consent };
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
  // Ticking the box on another shop adds that shop, and leaves the first one as it was.
  if (marketing && storefrontId && storefrontId !== subscriber.storefront_id) await addStorefront(subscriber, storefrontId, {
    consent_text: CONSENT_TEXT, confirmed_at: now.toISOString(), confirm_token_hash: null, confirm_expires_at: null,
  });
  try { await sendGiftEmail(subscriber, gift, token.token, storefrontId); }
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
  if (!gift?.storage_path) return null;
  await startSeriesAfterDownload(hashToken(token)).catch(() => {});
  return gift;
}

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{32,64}$/;

export async function findByUnsubscribeToken(token: unknown): Promise<Subscriber | null> {
  if (typeof token !== "string" || !TOKEN_SHAPE.test(token)) return null;
  const { data } = await getSupabase().from("subscribers").select("*").eq("unsubscribe_token", token).maybeSingle();
  return (data as Subscriber | null) ?? null;
}

/** Stops marketing emails from every shop in the workspace. Idempotent; an unknown token is quietly ignored. */
export async function unsubscribe(token: unknown, sendId?: unknown) {
  const subscriber = await findByUnsubscribeToken(token);
  if (!subscriber) return false;
  if (!subscriber.marketing_consent && subscriber.unsubscribed_at) return true;
  const now = new Date().toISOString();
  // The other shops go first: if this fails, they are still subscribed and pressing again starts over.
  const others = await getSupabase().from("subscriber_storefronts").delete().eq("subscriber_id", subscriber.id);
  if (others.error) throw new Error("Could not unsubscribe");
  const { error } = await getSupabase().from("subscribers").update({ marketing_consent: false, unsubscribed_at: now, updated_at: now }).eq("id", subscriber.id);
  if (error) throw new Error("Could not unsubscribe");
  // Already certain by now: nothing leaves without checking consent as it goes. These keep the pages and results right.
  const db = getSupabase();
  await Promise.all([
    db.from("email_enrolments").update({ status: "stopped", stop_reason: "unsubscribed", claimed_until: null }).eq("subscriber_id", subscriber.id).eq("status", "active"),
    typeof sendId === "string" && /^[0-9a-f-]{36}$/.test(sendId)
      ? db.from("email_sends").update({ unsubscribed_at: now }).eq("id", sendId).eq("subscriber_id", subscriber.id).is("unsubscribed_at", null) : null,
  ]);
  return true;
}

/** Only expose the consent evidence, never the confirmation tokens. */
export function additionalConsents(storeId: string) {
  return readAll<Pick<SubscriberStorefront, "subscriber_id" | "storefront_id" | "confirmed_at" | "consent_text">>(
    (from, to) => getSupabase().from("subscriber_storefronts").select("subscriber_id, storefront_id, confirmed_at, consent_text")
      .eq("store_id", storeId).not("confirmed_at", "is", null).order("subscriber_id").order("storefront_id").range(from, to),
    () => new HttpError(503, "Store subscriptions are temporarily unavailable."));
}

export type SubscriberSummary = { total: number; consented: number; unsubscribed: number; last7: number };

export async function listSubscribers(storeId = STORE_ID): Promise<{ subscribers: Subscriber[]; summary: SubscriberSummary }> {
  const subscribers = await readAll<Subscriber>((from, to) => getSupabase().from("subscribers").select("*").eq("store_id", storeId).order("created_at", { ascending: false }).order("id").range(from, to),
    () => new HttpError(503, "Subscribers are temporarily unavailable."));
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

async function sendConfirmEmail(subscriber: Subscriber, token: string, storefrontId = subscriber.storefront_id) {
  const env = getEnv();
  const deployment = getDeployment();
  if (!deployment.production && !emailAllowed(subscriber.email, deployment.emailAllowlist)) {
    console.warn("Non-production email blocked: recipient is not on EMAIL_ALLOWLIST");
    return false;
  }
  const shop = await shopIdentity(subscriber.store_id, storefrontId);
  // On the shop's own domain when it has one, so the page they land on is the shop they know.
  const confirm = new URL("/newsletter/confirm", shop.url ?? env.APP_URL);
  confirm.searchParams.set("token", token);
  confirm.searchParams.set("shop", shop.id);
  const message = buildConfirmEmail(shop, subscriber.email, confirm.toString(), CONFIRM_LIFETIME_DAYS);
  const { data, error } = await new Resend(env.RESEND_API_KEY).emails.send({
    from: `${senderName(shop.name)} <${ORDERS_EMAIL}>`, replyTo: shop.supportEmail || SUPPORT_EMAIL, to: subscriber.email,
    ...message,
    subject: deployment.production ? message.subject : `[${deployment.env === "preview" ? "Preview" : "Dev"}] ${message.subject}`,
  }, { idempotencyKey: `newsletter-${subscriber.id}-${hashToken(token).slice(0, 16)}`, signal: AbortSignal.timeout(15_000) });
  if (error || !data) throw new HttpError(502, "We couldn't send the email just now. Please try again in a minute.");
  return true;
}

/**
 * The newsletter form. Answers the same way whether the address is new, pending or already subscribed,
 * so it can't be used to find out who is on a list, and resends wait out the cooldown.
 */
export async function subscribeNewsletter(body: Record<string, unknown>, storeId = STORE_ID, source: "newsletter" | "popup" | "bag" = "newsletter") {
  if (typeof body.website === "string" && body.website.trim()) return { ok: true };
  if (!validEmail(body.email)) throw new HttpError(400, "Enter a valid email address.");
  const email = body.email.trim().toLowerCase();
  const db = getSupabase();
  const now = new Date();
  const storefrontId = await ownStorefront(body.storefrontId, storeId);
  const { data: found } = await db.from("subscribers").select("*").eq("store_id", storeId).eq("email", email).maybeSingle();
  let subscriber = found as Subscriber | null;
  if (subscriber?.marketing_consent) return joinAnotherShop(subscriber, storefrontId, now);
  if (subscriber?.last_sent_at && now.getTime() - Date.parse(subscriber.last_sent_at) < RESEND_COOLDOWN_MS) return { ok: true };

  const token = randomBytes(32).toString("base64url");
  const changes = {
    confirm_token_hash: hashToken(token),
    confirm_expires_at: new Date(now.getTime() + CONFIRM_LIFETIME_DAYS * 86400_000).toISOString(),
    last_sent_at: now.toISOString(), updated_at: now.toISOString(),
    ...joinsStorefront(subscriber, storefrontId),
  };
  if (subscriber) {
    const { data, error } = await db.from("subscribers").update(changes).eq("id", subscriber.id).select("*").single();
    if (error || !data) throw new HttpError(500, "Something went wrong. Please try again.");
    subscriber = data as Subscriber;
  } else {
    const { data, error } = await db.from("subscribers").insert({
      store_id: storeId, email, source, unsubscribe_token: randomBytes(24).toString("base64url"), marketing_consent: false, storefront_id: null, ...changes,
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

/** Someone already on the list signs up on another of the workspace's shops: that shop asks them to confirm too. */
async function joinAnotherShop(subscriber: Subscriber, storefrontId: string | null, now: Date) {
  if (!storefrontId || storefrontId === subscriber.storefront_id) return { ok: true };
  const db = getSupabase();
  const { data } = await db.from("subscriber_storefronts").select("*").eq("subscriber_id", subscriber.id).eq("storefront_id", storefrontId).maybeSingle();
  const joined = data as SubscriberStorefront | null;
  if (joined?.confirmed_at) return { ok: true };
  if (joined?.last_sent_at && now.getTime() - Date.parse(joined.last_sent_at) < RESEND_COOLDOWN_MS) return { ok: true };
  const token = randomBytes(32).toString("base64url");
  await addStorefront(subscriber, storefrontId, {
    confirm_token_hash: hashToken(token), confirm_expires_at: new Date(now.getTime() + CONFIRM_LIFETIME_DAYS * 86400_000).toISOString(), last_sent_at: now.toISOString(),
  });
  try { await sendConfirmEmail(subscriber, token, storefrontId); }
  catch (error) {
    await db.from("subscriber_storefronts").update({ last_sent_at: null }).eq("subscriber_id", subscriber.id).eq("storefront_id", storefrontId);
    throw error;
  }
  return { ok: true };
}

/** Whose sign-up a link confirms and on which shop; `another` when they were already on the list from a different one. */
async function pendingConfirmation(token: unknown) {
  if (typeof token !== "string" || !TOKEN_SHAPE.test(token)) return null;
  const db = getSupabase(), hash = hashToken(token);
  const live = (expires: string | null | undefined) => !!expires && Date.parse(expires) >= Date.now();
  const { data } = await db.from("subscribers").select("*").eq("confirm_token_hash", hash).maybeSingle();
  const subscriber = data as Subscriber | null;
  if (subscriber) return live(subscriber.confirm_expires_at) ? { subscriber, storefrontId: subscriber.storefront_id ?? null, another: false } : null;
  const { data: row } = await db.from("subscriber_storefronts").select("*").eq("confirm_token_hash", hash).maybeSingle();
  const joining = row as SubscriberStorefront | null;
  if (!joining || !live(joining.confirm_expires_at)) return null;
  const { data: person } = await db.from("subscribers").select("*").eq("id", joining.subscriber_id).eq("marketing_consent", true).maybeSingle();
  return person ? { subscriber: person as Subscriber, storefrontId: joining.storefront_id as string | null, another: true } : null;
}

/** What the confirmation page shows before the person presses the button; null for a bad or old link. */
export async function findNewsletterConfirmation(token: unknown): Promise<{ shop: ShopIdentity; email: string } | null> {
  const pending = await pendingConfirmation(token);
  return pending ? { shop: await shopIdentity(pending.subscriber.store_id, pending.storefrontId), email: pending.subscriber.email } : null;
}

/**
 * Confirms a newsletter sign-up. Done with a button press (POST), not by opening the link, so email
 * scanners that open links can't subscribe anyone. Returns the shop they joined (for the page that follows),
 * or null for a bad or old link.
 */
export async function confirmNewsletter(token: unknown): Promise<string | null> {
  const pending = await pendingConfirmation(token);
  if (!pending) return null;
  const { subscriber, storefrontId } = pending;
  const now = new Date().toISOString();
  if (pending.another && storefrontId) {
    const { error } = await getSupabase().from("subscriber_storefronts").update({
      confirmed_at: now, consent_text: NEWSLETTER_CONSENT, confirm_token_hash: null, confirm_expires_at: null,
    }).eq("subscriber_id", subscriber.id).eq("storefront_id", storefrontId);
    if (error) throw new HttpError(500, "Something went wrong. Please try again.");
    await startSeries(subscriber, storefrontId);
    return storefrontId;
  }
  const { error } = await getSupabase().from("subscribers").update({
    marketing_consent: true, consent_text: NEWSLETTER_CONSENT, consented_at: now, unsubscribed_at: null,
    confirm_token_hash: null, confirm_expires_at: null, updated_at: now,
  }).eq("id", subscriber.id);
  if (error) throw new HttpError(500, "Something went wrong. Please try again.");
  await startSeries(subscriber, subscriber.storefront_id ?? null);
  return subscriber.storefront_id ?? subscriber.store_id;
}

/** The shop's welcome emails, when it has the Email Automations app and switched them on. */
async function startSeries(subscriber: Pick<Subscriber, "id" | "store_id">, storefrontId: string | null) {
  const { enrolSignup } = await import("./email-automations");
  await enrolSignup(subscriber.store_id, storefrontId, subscriber.id);
  // They may have agreed from a bag they then left (lib/bag-follow-up.ts).
  const { startWaitingBags } = await import("./bag-follow-up");
  await startWaitingBags(subscriber.store_id, storefrontId, subscriber.id);
}

/**
 * Asking for the free download with the marketing box ticked is a sign-up too, but the address is only known
 * to be real once its link is used. Starts the series of the shop they ticked it on.
 */
async function startSeriesAfterDownload(tokenHash: string) {
  const db = getSupabase();
  const { data } = await db.from("subscribers").select("*").eq("download_token_hash", tokenHash).maybeSingle();
  const person = data as Subscriber | null;
  if (!person?.marketing_consent || person.download_count !== 1 || !person.last_sent_at) return;
  const asked = Date.parse(person.last_sent_at), same = (at: string | null) => !!at && Date.parse(at) === asked;
  const { data: joined } = await db.from("subscriber_storefronts").select("*").eq("subscriber_id", person.id).not("confirmed_at", "is", null);
  const other = ((joined ?? []) as SubscriberStorefront[]).find((row) => same(row.confirmed_at));
  if (other) await startSeries(person, other.storefront_id);
  else if (same(person.consented_at)) await startSeries(person, person.storefront_id ?? null);
}
