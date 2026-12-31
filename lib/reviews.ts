import { emailButton } from "./email-button";
import { shopEmail } from "./shop-email";
import { orderShop, type ShopIdentity } from "./shop-identity";
import { senderName } from "./physical-email";
import "server-only";
import { Resend } from "resend";
import { getSupabase } from "./supabase";
import { getDeployment, getEnv } from "./env";
import { emailAllowed } from "./deployment-rules";
import { HttpError } from "./http";
import { STORE_ID } from "./store-config";
import { hashToken, issueToken } from "./tokens";
import type { Order } from "./database.types";
import type { CatalogProduct } from "./catalog.types";
import { ORDERS_EMAIL, SUPPORT_EMAIL } from "./platform-email";
import { realPurchase, testOrder } from "./review-marketing";

// Customer reviews. A few days after an order arrives, the buyer gets exactly one email asking for a
// rating (sendReviewRequests, run daily by /api/cron/daily). The link is tied to that order; a review of a
// real purchase is marked verified. Reviews wait for the owner's approval before they show, and the buyer says
// whether the shop may also use theirs in marketing (lib/review-marketing.ts). The same link lets them change
// that answer or withdraw the review at any time.

export type Review = {
  id: string; store_id: string; order_id: string; product_id: string; rating: number; title: string | null; body: string | null;
  display_name: string; status: "pending" | "approved" | "hidden" | "withdrawn"; created_at: string; updated_at: string; approved_at: string | null;
  /** The buyer's answer to "may the shop use this in its marketing?"; null when they were never asked. */
  marketing_ok: boolean | null; marketing_answered_at: string | null;
  /** A real payment by someone other than the owner (lib/review-marketing.ts realPurchase). */
  verified: boolean;
};
export type PublicReview = Pick<Review, "id" | "rating" | "title" | "body" | "display_name" | "created_at" | "verified">;

/** Digital buyers are asked this long after buying; physical buyers this long after delivery. */
export const DIGITAL_DELAY_DAYS = 5;
export const PHYSICAL_DELAY_DAYS = 4;
/** Without a delivery date, ask this long after shipping. */
export const SHIPPED_DELAY_DAYS = 12;
/** Older orders are never asked: a request months later feels odd. */
export const MAX_AGE_DAYS = 60;
const BATCH = 40;

const DAY = 86400_000;

/** Whether an order should get its review request now. */
export function reviewDue(order: Order, now = Date.now()) {
  if (order.review_requested_at || order.email_status !== "sent" || (order.refunded_amount ?? 0) > 0 || order.cancelled_at) return false;
  if (now - Date.parse(order.created_at) > MAX_AGE_DAYS * DAY) return false;
  if ((order.kind ?? "digital") === "digital") return now - Date.parse(order.created_at) >= DIGITAL_DELAY_DAYS * DAY;
  if (order.delivered_at) return now - Date.parse(order.delivered_at) >= PHYSICAL_DELAY_DAYS * DAY;
  return !!order.shipped_at && now - Date.parse(order.shipped_at) >= SHIPPED_DELAY_DAYS * DAY;
}

function escape(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}
const shortName = (name: string) => name.split(":")[0].trim();

export function buildReviewEmail(productName: string, link: string, shop?: ShopIdentity | null) {
  const name = shortName(productName);
  const stars = [5, 4, 3, 2, 1].map((rating) => `<a href="${escape(`${link}&rating=${rating}`)}" style="display:inline-block;margin:0 2px;font-size:28px;line-height:1;color:#F5B400;text-decoration:none" aria-label="${rating} stars">★</a>`).reverse().join("");
  return {
    subject: `How is ${name} working for you?`,
    html: shop ? shopEmail(shop, {
      title: `How is ${name} working for you?`, heading: `How is ${name} working for you?`, preheader: "A rating takes ten seconds.", align: "center",
      body: `<p style="margin:0">A rating takes ten seconds and helps other people decide.</p>
<p style="margin:22px 0">${stars}</p>
${emailButton("Leave a short review", link, { margin: "0 auto 4px", color: shop.accent })}`,
      footer: "If something isn't right, just reply to this email and we'll sort it out.<br>We only ask once for each order.",
    }) : `<div style="font-family:system-ui,sans-serif;color:#171717;line-height:1.6;max-width:560px">
<p>Hi,</p>
<p>A quick one: how are you finding <strong>${escape(name)}</strong>? A rating takes ten seconds and helps other people decide.</p>
<p style="margin:22px 0">${stars}</p>
<p><a style="color:#2B59FF" href="${escape(link)}">Leave a short review</a></p>
<p>If something isn't right, just reply to this email and we'll sort it out.</p>
<p>Frank<br>PodStore</p>
<p style="font-size:12px;color:#737373">We only ask once for each order.</p>
</div>`,
    text: `Hi,

A quick one: how are you finding ${name}? A rating takes ten seconds and helps other people decide.

Leave a review: ${link}

If something isn't right, just reply to this email and we'll sort it out.

${shop?.name || "Frank\nPodStore"}

We only ask once for each order.`,
  };
}

function productNameFor(order: Order, products: Map<string, CatalogProduct>) {
  return (products.get(order.product_id)?.store_id === order.store_id ? products.get(order.product_id)?.name : null) ?? order.physical_snapshot?.items?.[0]?.name ?? order.product_snapshot?.name ?? "your order";
}

/** Sends the review requests that are due. Each order is claimed before sending, so it's asked at most once. */
export async function sendReviewRequests(now = Date.now()) {
  const db = getSupabase();
  const since = new Date(now - MAX_AGE_DAYS * DAY).toISOString();
  const { data, error } = await db.from("orders").select("*").is("review_requested_at", null)
    .gte("created_at", since).order("created_at").limit(500);
  if (error) throw new Error("Could not load orders for review requests");
  const due = ((data ?? []) as Order[]).filter((order) => !testOrder(order) && reviewDue(order, now)).slice(0, BATCH);
  if (!due.length) return { sent: 0, skipped: 0 };
  const { data: productRows } = await db.from("products").select("*").in("id", [...new Set(due.map((order) => order.product_id))]);
  const products = new Map(((productRows ?? []) as CatalogProduct[]).map((product) => [product.id, product]));
  const env = getEnv();
  const deployment = getDeployment();
  const resend = new Resend(env.RESEND_API_KEY);
  let sent = 0; let skipped = 0;
  for (const order of due) {
    const token = issueToken();
    const claimed = await db.from("orders").update({ review_requested_at: new Date(now).toISOString(), review_token_hash: token.hash })
      .eq("id", order.id).is("review_requested_at", null).select("id").maybeSingle();
    if (claimed.error || !claimed.data) { skipped += 1; continue; }
    if (!deployment.production && !emailAllowed(order.email, deployment.emailAllowlist)) { skipped += 1; continue; }
    const link = new URL("/review", env.APP_URL);
    link.searchParams.set("token", token.token);
    const shop = await orderShop(order);
    if (shop) link.searchParams.set("shop", shop.id);
    const message = buildReviewEmail(productNameFor(order, products), link.toString(), shop);
    const { error: sendError } = await resend.emails.send({
      from: `${shop ? senderName(shop.name) : "PodStore"} <${ORDERS_EMAIL}>`, replyTo: shop?.supportEmail || SUPPORT_EMAIL, to: order.email, ...message,
      subject: deployment.production ? message.subject : `[${deployment.env === "preview" ? "Preview" : "Dev"}] ${message.subject}`,
    }, { idempotencyKey: `review-${order.id}`, signal: AbortSignal.timeout(15_000) }).catch(() => ({ error: true }));
    if (sendError) {
      // Release the claim so tomorrow's run tries again.
      await db.from("orders").update({ review_requested_at: null, review_token_hash: null }).eq("id", order.id);
      skipped += 1;
    } else sent += 1;
  }
  return { sent, skipped };
}

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** The order behind a review link, its product, and any review already left. */
export async function reviewContext(token: unknown) {
  if (typeof token !== "string" || !TOKEN.test(token)) return null;
  const db = getSupabase();
  const { data: order } = await db.from("orders").select("*").eq("review_token_hash", hashToken(token)).maybeSingle();
  if (!order) return null;
  const found = order as Order;
  if (testOrder(found)) return null;
  const [{ data: product }, { data: review }] = await Promise.all([
    db.from("products").select("*").eq("id", found.product_id).eq("store_id", found.store_id).maybeSingle(),
    db.from("reviews").select("*").eq("order_id", found.id).eq("store_id", found.store_id).maybeSingle(),
  ]);
  const catalog = product as CatalogProduct | null;
  const suggestedName = found.customer_name ? found.customer_name.trim().split(/\s+/).map((part, index) => index ? `${part[0]}.` : part).slice(0, 2).join(" ") : "";
  return { order: found, productName: catalog?.name ?? productNameFor(found, new Map()), productId: found.product_id, review: (review as Review | null) ?? null, suggestedName };
}

const clip = (value: unknown, max: number) => typeof value === "string" && value.trim() ? value.trim().replace(/\s+\n/g, "\n").slice(0, max) : null;

/** Saves (or, while still waiting for approval, updates) the buyer's review. */
export async function submitReview(body: Record<string, unknown>) {
  const context = await reviewContext(body.token);
  if (!context) throw new HttpError(404, "This review link isn't valid. Reply to your order email and we'll help.");
  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new HttpError(400, "Choose from 1 to 5 stars.");
  const name = clip(body.name, 40);
  if (!name) throw new HttpError(400, "Add the name to show with your review, like “Sam K.”.");
  if (typeof body.marketing !== "boolean") throw new HttpError(400, "Choose yes or no: may the shop use your review in its marketing?");
  const now = new Date().toISOString();
  const values = {
    rating, title: clip(body.title, 80), body: clip(body.body, 2000), display_name: name, updated_at: now, status: "pending" as const,
    marketing_ok: body.marketing, marketing_answered_at: now, verified: await realPurchase(context.order),
  };
  const db = getSupabase();
  if (context.review) {
    // Someone who withdrew their review may write a new one; it waits for the owner like any other.
    const { status } = context.review;
    if (status !== "pending" && status !== "withdrawn") throw new HttpError(409, status === "approved" ? "Your review is already published. Thank you!" : "The shop isn't showing this review, so it can't be edited. You can still withdraw it.");
    const { data, error } = await db.from("reviews").update(values).eq("id", context.review.id)
      .eq("store_id", context.order.store_id).eq("status", status).select("id").maybeSingle();
    if (error) throw new HttpError(500, "Could not save your review. Please try again.");
    if (!data) throw new HttpError(409, "Your review changed. Reload before editing it again.");
  } else {
    const { error } = await db.from("reviews").insert({ store_id: context.order.store_id, order_id: context.order.id, product_id: context.productId, ...values });
    if (error) throw new HttpError(500, "Could not save your review. Please try again.");
  }
  return { ok: true };
}

async function buyersReview(token: unknown) {
  const context = await reviewContext(token);
  if (!context) throw new HttpError(404, "This review link isn't valid. Reply to your order email and we'll help.");
  if (!context.review || context.review.status === "withdrawn") throw new HttpError(409, "There's no review to change. Reload the page.");
  return { review: context.review, storeId: context.order.store_id };
}
/** The buyer changes their mind about marketing. Takes effect the next time each place is shown. */
export async function answerMarketing(body: Record<string, unknown>) {
  if (typeof body.marketing !== "boolean") throw new HttpError(400, "Choose yes or no.");
  const { review, storeId } = await buyersReview(body.token);
  // The name they agreed to is the one shown to them; if the review changed in another tab, they look again.
  if (body.marketing && body.name !== review.display_name) throw new HttpError(409, "Your review changed. Reload the page and answer again.");
  const { data, error } = await getSupabase().from("reviews").update({ marketing_ok: body.marketing, marketing_answered_at: new Date().toISOString() })
    .eq("id", review.id).eq("store_id", storeId).neq("status", "withdrawn").eq("display_name", review.display_name).select("id").maybeSingle();
  if (error) throw new HttpError(500, "Could not save your answer. Please try again.");
  if (!data) throw new HttpError(409, "Your review changed. Reload the page and answer again.");
  return { ok: true };
}
/** The buyer takes their review back: it leaves every place, and their words and name are erased. */
export async function withdrawReview(body: Record<string, unknown>) {
  const { review, storeId } = await buyersReview(body.token);
  const now = new Date().toISOString();
  const { error } = await getSupabase().from("reviews").update({
    status: "withdrawn", title: null, body: null, display_name: "Withdrawn", marketing_ok: false, marketing_answered_at: now, approved_at: null, updated_at: now,
  }).eq("id", review.id).eq("store_id", storeId);
  if (error) throw new HttpError(500, "Could not withdraw your review. Please try again.");
  return { ok: true };
}

export async function listReviews(storeId = STORE_ID) {
  const { data, error } = await getSupabase().from("reviews").select("*").eq("store_id", storeId).order("created_at", { ascending: false }).limit(500);
  if (error) throw new HttpError(503, "Reviews are temporarily unavailable.");
  return (data ?? []) as Review[];
}

export async function setReviewStatus(body: Record<string, unknown>, storeId = STORE_ID) {
  if (typeof body.id !== "string" || !["approved", "hidden", "pending"].includes(String(body.status))) throw new HttpError(400, "Choose a review and what to do with it.");
  const status = body.status as Review["status"];
  const now = new Date().toISOString();
  const db = getSupabase();
  // Publishing is a decision about the words on screen: a buyer can still edit while a review waits.
  let change = db.from("reviews").update({ status, updated_at: now, approved_at: status === "approved" ? now : null })
    .eq("id", body.id).eq("store_id", storeId).neq("status", "withdrawn");
  if (status === "approved") change = change.eq("updated_at", typeof body.updatedAt === "string" && !Number.isNaN(Date.parse(body.updatedAt)) ? body.updatedAt : "1970-01-01T00:00:00Z");
  const { data, error } = await change.select("*").maybeSingle();
  if (error) throw new HttpError(500, "Could not save the change.");
  if (!data) {
    const { data: row } = await db.from("reviews").select("status").eq("id", body.id).eq("store_id", storeId).maybeSingle();
    if (!row) throw new HttpError(404, "That review no longer exists.");
    throw new HttpError(409, row.status === "withdrawn" ? "The buyer withdrew this review." : "The buyer changed this review. Read it again before publishing.");
  }
  return data as Review;
}

const PUBLIC = "id, rating, title, body, display_name, created_at, verified";
const REVIEW_ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
/**
 * Approved reviews for a product page, newest first, with the average. `linked` is the review a homepage,
 * pop-up or email links to (?review=<id>): it is on the page however old it is.
 */
export async function approvedReviews(productId: string, storeId = STORE_ID, linked?: unknown) {
  const approved = () => getSupabase().from("reviews").select(PUBLIC).eq("store_id", storeId).eq("product_id", productId).eq("status", "approved");
  const { data } = await approved().order("created_at", { ascending: false }).limit(50);
  const reviews = (data ?? []) as PublicReview[];
  if (typeof linked === "string" && REVIEW_ID.test(linked) && reviews.length === 50 && !reviews.some((review) => review.id === linked)) {
    const { data: extra } = await approved().eq("id", linked).maybeSingle();
    if (extra) reviews.push(extra as PublicReview);
  }
  const average = reviews.length ? Math.round(reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length * 10) / 10 : 0;
  return { reviews, count: reviews.length, average };
}
