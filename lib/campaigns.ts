import { readAll } from "./read-all";
import "server-only";
import { Resend } from "resend";
import { getStore } from "./catalog";
import { senderName } from "./physical-email";
import { getSupabase } from "./supabase";
import { getDeployment, getEnv } from "./env";
import { emailAllowed } from "./deployment-rules";
import { HttpError } from "./http";
import { unsubscribeUrl, validEmail } from "./subscribers";
import { liveProducts } from "./site-products";
import type { SiteProduct } from "./store-site";
import { publicProductUrl } from "./domains";
import { emailImageUrl } from "./email-images";
import { emailButton } from "./email-button";
import { listSenders, ownDomainSending, senderAddress, senderReady } from "./email-senders";
import { createHash } from "node:crypto";
import { allowanceLeft, claimEmail, deliver, deliverTest, paced } from "./marketing-send";
import { marketingState } from "./ses";
import type { EmailSender } from "./email-automations-shared";
import type { EmailCampaign, Order } from "./database.types";
import { findSale, saleSaid } from "./sales";
import { saleState, type Sale } from "./sales-shared";
import type { Checkout } from "./catalog.types";
import { inAudience, parseAudience, segmentKey, STANDALONE, type AudienceSummary, type Brand, type Segment } from "./audience-lists";
import { ORDERS_EMAIL, SUPPORT_EMAIL } from "./platform-email";
import { emailReviews, type EmailReview } from "./review-marketing";
import { parseReviewRef, reviewText, VERIFIED } from "./review-refs";

// Email campaigns (/admin/campaigns): the owner writes one email and sends it to every subscriber who
// agreed to marketing emails and hasn't unsubscribed. Each email carries that person's own unsubscribe
// link and one-click unsubscribe headers. Every delivery is recorded per subscriber, so pressing Send
// again (or a retry after a timeout) only reaches the people who haven't had it yet.

export type { EmailCampaign };
export const SUBJECT_MAX = 150;
/** How many products one email can showcase. */
export const SHOWCASE_MAX = 3;
/** A product as shown in an email: everything absolute, since it is read in an inbox. */
export type ShowcaseProduct = { id: string; name: string; tagline: string; price: number | null; currency: string; image: string | null; url: string };
export const BODY_MAX = 10_000;
/** Resend accepts up to 100 emails per batch call. */
const BATCH = 100;
/** One send request stays well inside the function time limit; a larger list continues on the next press. */
const PER_REQUEST = 1_000;

type Recipient = { id: string; email: string; unsubscribe_token: string; shops: string[]; segment: Segment };
type Person = { id: string; email: string; unsubscribe_token: string; source: string; gift_product_id: string | null; storefront_id: string | null };

function escape(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Validates a draft. The button is optional but needs both a label and an https:// link. */
export function parseCampaign(body: Record<string, unknown>) {
  const subject = typeof body.subject === "string" ? body.subject.replace(/\s+/g, " ").trim() : "";
  const text = typeof body.body === "string" ? body.body.replace(/\r\n/g, "\n").trim() : "";
  const buttonLabel = typeof body.buttonLabel === "string" ? body.buttonLabel.trim() : "";
  const buttonUrl = typeof body.buttonUrl === "string" ? body.buttonUrl.trim() : "";
  if (!subject) throw new HttpError(400, "Add a subject line.");
  if (subject.length > SUBJECT_MAX) throw new HttpError(400, `Keep the subject to ${SUBJECT_MAX} characters or fewer.`);
  if (!text) throw new HttpError(400, "Write the email before saving.");
  if (text.length > BODY_MAX) throw new HttpError(400, "This email is too long. Keep it under 10,000 characters.");
  if (!!buttonLabel !== !!buttonUrl) throw new HttpError(400, "A button needs both a label and a link.");
  if (buttonLabel.length > 40) throw new HttpError(400, "Keep the button label to 40 characters or fewer.");
  if (buttonUrl) {
    let url: URL;
    try { url = new URL(buttonUrl); } catch { throw new HttpError(400, "The button link isn't a valid web address."); }
    if (url.protocol !== "https:" || buttonUrl.length > 500) throw new HttpError(400, "The button link must start with https://.");
  }
  const ids = Array.isArray(body.productIds) ? body.productIds : [];
  if (ids.length > SHOWCASE_MAX) throw new HttpError(400, `Showcase up to ${SHOWCASE_MAX} products in one email.`);
  const productIds = [...new Set(ids.map((id) => (typeof id === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(id) ? id : null)))];
  if (productIds.includes(null)) throw new HttpError(400, "Choose products from your store.");
  let audience;
  try { audience = parseAudience(body.audience); } catch (error) { throw new HttpError(400, (error as Error).message); }
  const review = body.review == null ? null : parseReviewRef(body.review);
  if (body.review != null && !review) throw new HttpError(400, "Choose the review again.");
  return {
    subject, body: text, button_label: buttonLabel || null, button_url: buttonUrl || null, product_ids: productIds as string[], audience,
    // Left out entirely, the draft keeps the review it has.
    ...(body.review === undefined ? {} : { review }),
  };
}

const money = (amount: number, currency: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency }).format(amount / 100);

export async function asShowcase(p: SiteProduct, storeId: string): Promise<ShowcaseProduct> {
  return {
    id: p.id, name: p.name, tagline: p.tagline, price: p.price, currency: p.currency,
    // A small JPEG made for inboxes, never the original upload (lib/email-images.ts).
    image: p.image ? emailImageUrl(p.id, new URL(p.image, getEnv().APP_URL).toString()) : null,
    url: await publicProductUrl({ id: p.id, slug: p.slug, kind: p.kind, store_id: storeId, storefront_id: p.storefrontId ?? null }),
  };
}

/** The live products an email showcases, in the order the owner picked them. Drafts are left out. */
export async function showcaseProducts(ids: string[], storeId: string): Promise<ShowcaseProduct[]> {
  if (!ids.length) return [];
  const all = await liveProducts(storeId);
  return Promise.all(ids.flatMap((id) => all.filter((p) => p.id === id)).map((p) => asShowcase(p, storeId)));
}

/**
 * Tags the links that lead to this store (its products, and a button pointing at the same sites) so sales they
 * bring in are credited to the campaign in Analytics (lib/arrival.ts). Links to other sites are left as written.
 */
export function tagCampaignLinks<T extends Pick<EmailCampaign, "subject" | "button_url" | "sale_id">>(campaign: T, products: ShowcaseProduct[], ownPages: (string | null)[] = [], review: EmailReview | null = null): { campaign: T; products: ShowcaseProduct[]; review: EmailReview | null } {
  const name = campaign.subject.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "campaign";
  const hosts = new Set<string>();
  const tagged = (url: string) => {
    try {
      const u = new URL(url);
      u.searchParams.set("utm_source", "email"); u.searchParams.set("utm_medium", "email"); u.searchParams.set("utm_campaign", name);
      return u.toString();
    } catch { return url; }
  };
  for (const page of [...products.map((p) => p.url), ...ownPages]) { try { hosts.add(new URL(page ?? "").host); } catch { /* not a link */ } }
  try { hosts.add(new URL(getEnv().APP_URL).host); } catch { /* not configured */ }
  // A sale's button always leads to the store's own page.
  const ownButton = !!campaign.sale_id || (() => { try { return !!campaign.button_url && hosts.has(new URL(campaign.button_url).host); } catch { return false; } })();
  return {
    campaign: ownButton && campaign.button_url ? { ...campaign, button_url: tagged(campaign.button_url) } : campaign,
    products: products.map((p) => ({ ...p, url: tagged(p.url) })),
    review: review && { ...review, url: tagged(review.url) },
  };
}

/** A product inside an email: photo, name, price and a button. */
export const productCard = (p: ShowcaseProduct, color?: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;border:1px solid #e5e5e5;border-radius:12px;border-collapse:separate">
<tr>${p.image ? `<td width="164" style="padding:12px;vertical-align:top"><a href="${escape(p.url)}"><img src="${escape(p.image)}" alt="${escape(p.name)}" width="140" style="display:block;width:140px;max-width:140px;height:auto;border-radius:8px;border:0;outline:none"></a></td>` : ""}
<td style="padding:14px 16px;vertical-align:top"><p style="margin:0;font-size:16px;font-weight:700">${escape(p.name)}</p>${p.tagline ? `<p style="margin:4px 0 0;font-size:14px;color:#525252">${escape(p.tagline)}</p>` : ""}${p.price != null ? `<p style="margin:8px 0 0;font-size:15px;font-weight:700">${escape(money(p.price, p.currency))}</p>` : ""}
${emailButton("Shop now", p.url, { size: "small", margin: "12px 0 0", color })}</td></tr></table>`;
/** The same product in the plain-text version. */
export const productLine = (p: ShowcaseProduct) =>
  `${p.name}${p.price != null ? ` (${money(p.price, p.currency)})` : ""}${p.tagline ? `\n${p.tagline}` : ""}\nShop now: ${p.url}`;

/** A buyer's review inside an email: their words, stars and name as they gave them, the cut marked, and the full review a click away. */
export const reviewCard = (review: EmailReview) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;border:1px solid #e5e5e5;border-radius:12px;border-collapse:separate">
<tr><td style="padding:18px 20px;text-align:left"><p style="margin:0;font-size:18px;line-height:22px;color:#b07900" aria-label="Rated ${review.rating} out of 5">${"★".repeat(review.rating)}${"☆".repeat(5 - review.rating)}</p>${review.title ? `<p style="margin:8px 0 0;font-size:16px;font-weight:700;color:#171717">${escape(review.title)}</p>` : ""}${review.text ? `<p style="margin:8px 0 0;font-size:16px;line-height:24px;color:#171717">${escape(reviewText(review)).replace(/\n/g, "<br>")}</p>` : ""}
<p style="margin:10px 0 0;font-size:14px;line-height:20px;color:#525252"><strong>${escape(review.name)}</strong> · ${VERIFIED} of ${escape(review.productName)}<br><a style="color:#525252" href="${escape(review.url)}">${review.before || review.after ? "Read the full review" : "See it on the product page"}</a></p></td></tr></table>`;
export const reviewLine = (review: EmailReview) =>
  `${review.rating} out of 5 stars${review.title ? `\n${review.title}` : ""}${review.text ? `\n${reviewText(review)}` : ""}\n${review.name}, ${VERIFIED.toLowerCase()} of ${review.productName}\n${review.before || review.after ? "Read the full review" : "See it on the product page"}: ${review.url}`;

/**
 * The buyer's review a campaign shows. An email can't be taken back, so one that names a review which can't be
 * used right now isn't sent at all, and a review only goes out under the shop whose product it is about.
 */
export async function campaignReview(campaign: Pick<EmailCampaign, "review" | "audience">, storeId: string): Promise<EmailReview | null> {
  if (!campaign.review) return null;
  const [review] = await emailReviews(storeId, [campaign.review]);
  if (!review) throw new HttpError(409, "This email's review can't be used any more. It was hidden, withdrawn, changed or refunded, or the buyer said no to marketing. Choose another review or remove it.");
  let shops = campaign.audience?.brands ?? [];
  if (!shops.length) {
    const [brands, loose] = await Promise.all([workspaceBrands(storeId), getSupabase().from("products").select("id").eq("store_id", storeId).is("storefront_id", null).is("deleted_at", null).limit(1)]);
    shops = [...brands.map((brand) => brand.id), ...(loose.data?.length ? [STANDALONE] : [])];
  }
  if (shops.length !== 1 || shops[0] !== (review.storefrontId ?? STANDALONE)) throw new HttpError(409, "A review can only go out from the store that sells the product. Choose just that store for this email, or remove the review.");
  return review;
}

/** The email itself: paragraphs from blank lines, an optional button, and the unsubscribe footer. */
export function buildCampaignEmail(
  campaign: Pick<EmailCampaign, "subject" | "body" | "button_label" | "button_url">,
  storeName: string,
  unsubscribe: string,
  products: ShowcaseProduct[] = [],
  postalAddress: string | null = null,
  review: EmailReview | null = null,
) {
  const address = postalAddress?.split("\n").join(", ");
  const paragraphs = campaign.body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  // Tables, not flexbox: email apps (Outlook especially) only lay out tables reliably.
  const showcase = [...products.map((p) => productCard(p)), ...(review ? [reviewCard(review)] : [])].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#171717;max-width:560px">
${paragraphs.map((p) => `<p>${escape(p).replace(/\n/g, "<br>")}</p>`).join("\n")}
${showcase}
${campaign.button_label && campaign.button_url ? emailButton(campaign.button_label, campaign.button_url) : ""}
<p style="font-size:12px;color:#737373;margin-top:32px">You're getting this because you asked to hear from ${escape(storeName)} about new products and offers. <a style="color:#737373" href="${escape(unsubscribe)}">Unsubscribe</a>${address ? `<br>${escape(storeName)}, ${escape(address)}` : ""}</p>
</div>`;
  const productText = products.map((p) => `\n\n${productLine(p)}`).join("") + (review ? `\n\n${reviewLine(review)}` : "");
  const text = `${paragraphs.join("\n\n")}${productText}${campaign.button_label && campaign.button_url ? `\n\n${campaign.button_label}: ${campaign.button_url}` : ""}

You're getting this because you asked to hear from ${storeName} about new products and offers. Unsubscribe: ${unsubscribe}${address ? `\n${storeName}, ${address}` : ""}`;
  return { subject: campaign.subject, html, text };
}

export async function listCampaigns(storeId: string): Promise<EmailCampaign[]> {
  return readAll<EmailCampaign>((from, to) => getSupabase().from("email_campaigns").select("*").eq("store_id", storeId).order("created_at", { ascending: false }).order("id").range(from, to),
    () => new HttpError(503, "Email campaigns are temporarily unavailable."));
}

/** Reads every row of a query, a thousand at a time. */
async function everyRow<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>, failure: string) {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new HttpError(503, failure);
    rows.push(...((data ?? []) as T[]));
    if (!data || (data as unknown[]).length < 1000) return rows;
  }
}

type Kinds = Set<"digital" | "physical">;
/** What an order or a bag held: each line of a cart, or the one product of a single checkout. */
function kindsOf(row: { kind?: string | null; product_id?: string | null; cart_snapshot?: Order["cart_snapshot"] }, productKinds: Map<string, string>): Kinds {
  const lines = row.cart_snapshot?.lines;
  if (lines?.length) return new Set(lines.map((line) => (line.digital ? "digital" : "physical")));
  const kind = row.kind ?? (row.product_id ? productKinds.get(row.product_id) : null) ?? "digital";
  return new Set([kind === "physical" ? "physical" : "digital"]);
}

/** Which brands an order or a bag belongs to: its storefront, or "standalone" for the workspace's own shop. */
function brandsOf(row: { product_id?: string | null; cart_snapshot?: Order["cart_snapshot"] }, productBrand: Map<string, string>): string[] {
  if (row.cart_snapshot?.storefrontId) return [row.cart_snapshot.storefrontId];
  const ids = row.cart_snapshot?.lines?.map((line) => line.productId) ?? (row.product_id ? [row.product_id] : []);
  return [...new Set(ids.map((id) => productBrand.get(id) ?? STANDALONE))];
}

/** The workspace's storefronts, named as their sites name them. */
export async function workspaceBrands(storeId: string): Promise<Brand[]> {
  const { data, error } = await getSupabase().from("storefronts").select("id, site_draft, site_published").eq("store_id", storeId).is("deleted_at", null).order("created_at");
  if (error) throw new HttpError(503, "Your storefronts could not be loaded.");
  return ((data ?? []) as { id: string; site_draft: { name?: string } | null; site_published: { name?: string } | null }[])
    .map((row) => ({ id: row.id, name: row.site_published?.name || row.site_draft?.name || "Untitled storefront" }));
}

/**
 * Everyone who said yes to marketing emails and hasn't unsubscribed since, each with the product lists
 * they are on (lib/audience-lists.ts). Orders and bag reminders only sort subscribers into lists: they
 * never add anyone who didn't agree to marketing emails.
 */
async function audience(storeId: string): Promise<Recipient[]> {
  const db = getSupabase();
  const people = await everyRow<Person>((from, to) => db.from("subscribers").select("id, email, unsubscribe_token, source, gift_product_id, storefront_id")
    .eq("store_id", storeId).eq("marketing_consent", true).is("unsubscribed_at", null).order("created_at").range(from, to), "Your subscribers could not be loaded.");
  if (!people.length) return [];
  const [products, orders, bags, joined, blocked] = await Promise.all([
    everyRow<{ id: string; kind: string; storefront_id: string | null }>((from, to) => db.from("products").select("id, kind, storefront_id").eq("store_id", storeId).order("created_at").range(from, to), "Your products could not be loaded."),
    everyRow<Pick<Order, "email" | "kind" | "product_id" | "cart_snapshot">>((from, to) => db.from("orders").select("email, kind, product_id, cart_snapshot").eq("store_id", storeId).order("created_at").range(from, to), "Your orders could not be loaded."),
    everyRow<Pick<Checkout, "reminder_email" | "recovery_email" | "kind" | "product_id" | "cart_snapshot">>((from, to) => db.from("checkouts").select("reminder_email, recovery_email, kind, product_id, cart_snapshot")
      .eq("store_id", storeId).not("reminder_email", "is", null).order("created_at").range(from, to), "Your shoppers' bags could not be loaded."),
    everyRow<{ subscriber_id: string; storefront_id: string }>((from, to) => db.from("subscriber_storefronts").select("subscriber_id, storefront_id")
      .eq("store_id", storeId).not("confirmed_at", "is", null).order("subscriber_id").order("storefront_id").range(from, to), "Your subscribers could not be loaded."),
    // Addresses that bounced or reported an email as spam are never written to again.
    everyRow<{ email: string }>((from, to) => db.from("email_suppressions").select("email").eq("store_id", storeId).order("email").range(from, to), "Your subscribers could not be loaded."),
  ]);
  const unreachable = new Set(blocked.map((row) => row.email));
  const productKinds = new Map(products.map((p) => [p.id, p.kind]));
  const productBrand = new Map(products.map((p) => [p.id, p.storefront_id ?? STANDALONE]));
  const storefrontKinds = new Map<string, Kinds>();
  for (const p of products) if (p.storefront_id) {
    const kinds = storefrontKinds.get(p.storefront_id) ?? new Set();
    kinds.add(p.kind === "physical" ? "physical" : "digital");
    storefrontKinds.set(p.storefront_id, kinds);
  }
  const byEmail = new Map<string, { kinds: Kinds; buyer: boolean; brands: Set<string> }>();
  const note = (email: string | null | undefined, kinds: Kinds, brands: string[], bought: boolean) => {
    if (!email) return;
    const key = email.trim().toLowerCase();
    const entry = byEmail.get(key) ?? { kinds: new Set(), buyer: false, brands: new Set() };
    kinds.forEach((kind) => entry.kinds.add(kind));
    brands.forEach((brand) => entry.brands.add(brand));
    entry.buyer ||= bought;
    byEmail.set(key, entry);
  };
  for (const order of orders) note(order.email, kindsOf(order, productKinds), brandsOf(order, productBrand), true);
  for (const bag of bags) note(bag.reminder_email ?? bag.recovery_email, kindsOf(bag, productKinds), brandsOf(bag, productBrand), false);

  const alsoOn = new Map<string, string[]>();
  for (const row of joined) alsoOn.set(row.subscriber_id, [...(alsoOn.get(row.subscriber_id) ?? []), row.storefront_id]);

  return people.filter((person) => !unreachable.has(person.email.toLowerCase())).map((person) => {
    // Every shop they said yes to, the first one first.
    const shops = [...(person.storefront_id ? [person.storefront_id] : []), ...(alsoOn.get(person.id) ?? [])];
    const kinds: Kinds = new Set();
    const brands = new Set<string>();
    if (person.source === "free-download" && person.gift_product_id) {
      kinds.add(productKinds.get(person.gift_product_id) === "physical" ? "physical" : "digital");
      brands.add(productBrand.get(person.gift_product_id) ?? STANDALONE);
    }
    for (const shop of shops) {
      storefrontKinds.get(shop)?.forEach((kind) => kinds.add(kind));
      brands.add(shop);
    }
    const history = byEmail.get(person.email);
    history?.kinds.forEach((kind) => kinds.add(kind));
    history?.brands.forEach((brand) => brands.add(brand));
    return {
      id: person.id, email: person.email, unsubscribe_token: person.unsubscribe_token, shops,
      segment: { digital: kinds.has("digital"), physical: kinds.has("physical"), buyer: !!history?.buyer, brands: [...brands].sort() },
    };
  });
}

/** Each subscriber's lists, for the Subscribers page. Only people who agreed to marketing emails have any. */
export async function subscriberSegments(storeId: string) {
  return new Map((await audience(storeId)).map((person) => [person.id, person.segment]));
}

/** How the list splits into product lists, for the campaign editor to count any choice of audience. */
export async function audienceSummary(storeId: string): Promise<AudienceSummary> {
  const [people, storefronts, loose] = await Promise.all([
    audience(storeId), workspaceBrands(storeId),
    getSupabase().from("products").select("id").eq("store_id", storeId).is("storefront_id", null).is("deleted_at", null).limit(1),
  ]);
  const combos: Record<string, number> = {};
  for (const person of people) combos[segmentKey(person.segment)] = (combos[segmentKey(person.segment)] ?? 0) + 1;
  // Standalone products are a brand to choose when the workspace sells any, or someone is tied to one.
  const standalone = !!loose.data?.length || people.some((person) => person.segment.brands.includes(STANDALONE));
  return { total: people.length, combos, brands: [...(standalone ? [{ id: STANDALONE, name: "Standalone products" }] : []), ...storefronts] };
}

/**
 * Who an email comes from: a campaign for one storefront goes out under that brand's name, so its
 * customers never hear from the workspace instead. In anything wider, each person hears from the storefront
 * they signed up on, or the first of theirs the campaign is for. The workspace's name is only for people who signed up outside any storefront.
 */
async function senderFor(campaign: EmailCampaign, storeName: string, storeId: string) {
  const chosen = campaign.audience?.brands ?? [], only = chosen.length === 1 ? chosen[0] : null;
  const names = new Map(only === STANDALONE ? [] : (await workspaceBrands(storeId)).map((brand) => [brand.id, brand.name]));
  return (shops: string[] = []) => {
    const known = (only ? [only] : shops).filter((shop) => names.has(shop));
    const id = known.find((shop) => chosen.includes(shop)) ?? known[0];
    return id ? { id, name: names.get(id)! } : { id: null, name: storeName };
  };
}

/**
 * Which address each of the workspace's shops sends from, once shops send from their own domains; null while
 * campaigns still leave from PodStore's address. A shop without a working address gets nothing to send with:
 * there is no shared one to fall back on.
 */
async function ownSenders(storeId: string) {
  if (!(await ownDomainSending())) return null;
  const [senders, brands] = await Promise.all([listSenders(storeId), workspaceBrands(storeId)]);
  const ready = senders.filter(senderReady);
  // People added by hand belong to no storefront; with a single one, that is plainly who they hear from.
  return (shop: string | null): EmailSender | null =>
    ready.find((sender) => sender.storefront_id === shop) ?? (shop === null && brands.length === 1 && ready.length === 1 ? ready[0] : null);
}
/** For the campaigns page: whether own-domain sending is on, and which shops (or "standalone") can send. */
export async function campaignSending(storeId: string): Promise<{
  live: boolean;
  ready: string[];
  addresses?: Record<string, { name: string; address: string }>;
}> {
  if (!(await ownDomainSending())) return { live: false, ready: [] };
  const addresses = Object.fromEntries((await listSenders(storeId)).filter(senderReady)
    .map(sender => [sender.storefront_id ?? STANDALONE, { name: sender.from_name, address: senderAddress(sender) }]));
  return { live: true, ready: Object.keys(addresses), addresses };
}
const NO_SENDER = "Marketing emails go out from your shop's own domain. Set one up under Email senders, then send this campaign.";

async function findCampaign(id: unknown, storeId: string) {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, "Choose a campaign.");
  const { data, error } = await getSupabase().from("email_campaigns").select("*").eq("id", id).eq("store_id", storeId).maybeSingle();
  if (error) throw new HttpError(503, "Email campaigns are temporarily unavailable.");
  if (!data) throw new HttpError(404, "That campaign no longer exists.");
  return data as EmailCampaign;
}

/** Creates a draft, or updates one that hasn't started sending. */
export async function saveCampaign(body: Record<string, unknown>, storeId: string) {
  const fields = parseCampaign(body);
  const db = getSupabase();
  if (body.id) {
    const current = await findCampaign(body.id, storeId);
    if (current.status !== "draft") throw new HttpError(409, "This campaign has already been sent, so it can't be edited.");
    // A sale's email goes to the people of the sale's storefront, with a button to the sale.
    if (current.sale_id) {
      fields.audience = { lists: fields.audience?.lists ?? ["digital", "physical", "other"], buyersOnly: fields.audience?.buyersOnly ?? false, brands: current.audience?.brands ?? [] };
      fields.button_url = current.button_url;
      if (!fields.button_url) fields.button_label = null;
    }
    const { data, error } = await db.from("email_campaigns").update({ ...fields, updated_at: new Date().toISOString() })
      .eq("id", current.id).eq("store_id", storeId).eq("status", "draft").select("*").single();
    if (error) throw new HttpError(503, "The draft could not be saved.");
    return data as EmailCampaign;
  }
  const { data, error } = await db.from("email_campaigns").insert({ store_id: storeId, ...fields }).select("*").single();
  if (error) throw new HttpError(503, "The draft could not be saved.");
  return data as EmailCampaign;
}

export async function deleteCampaign(id: unknown, storeId: string) {
  const current = await findCampaign(id, storeId);
  if (current.status !== "draft") throw new HttpError(409, "Sent campaigns are kept as a record.");
  if (current.sale_id) throw new HttpError(409, "This email belongs to a sale. Untick Email in the sale instead.");
  const { error } = await getSupabase().from("email_campaigns").delete().eq("id", current.id).eq("store_id", storeId).eq("status", "draft");
  if (error) throw new HttpError(503, "The draft could not be deleted.");
}

/** One id per person per campaign, so a repeated request is the same email to the provider too. */
function campaignSendId(campaignId: string, personId: string) {
  const h = createHash("sha256").update(`campaign:${campaignId}:${personId}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function mailer() {
  const env = getEnv();
  return { resend: new Resend(env.RESEND_API_KEY), deployment: getDeployment() };
}
const tag = (subject: string, deployment: ReturnType<typeof getDeployment>) =>
  deployment.production ? subject : `[${deployment.env === "preview" ? "Preview" : "Dev"}] ${subject}`;

/** Sends the draft to the owner only, so they can see it in their own inbox first. */
export async function sendTestCampaign(id: unknown, to: unknown, storeId: string) {
  if (!validEmail(to)) throw new HttpError(400, "Your account has no email address to send a test to.");
  const campaign = await findCampaign(id, storeId);
  const { resend, deployment } = mailer();
  if (!deployment.production && !emailAllowed(to, deployment.emailAllowlist)) throw new HttpError(403, "Test emails outside production only go to addresses on the email allowlist.");
  const store = await getStore(storeId);
  const { id: shop, name } = (await senderFor(campaign, store.name, storeId))();
  const linked = tagCampaignLinks(campaign, await showcaseProducts(campaign.product_ids ?? [], storeId), [], await campaignReview(campaign, storeId));
  const own = await ownSenders(storeId);
  if (own) {
    const from = own(shop);
    if (!from) throw new HttpError(409, NO_SENDER);
    return deliverTest(from, to.trim(), buildCampaignEmail(linked.campaign, name, unsubscribeUrl("test", shop), linked.products, from.postal_address, linked.review));
  }
  const message = buildCampaignEmail(linked.campaign, name, unsubscribeUrl("test", shop), linked.products, null, linked.review);
  const { error } = await resend.emails.send({
    from: `${senderName(name)} <${ORDERS_EMAIL}>`, replyTo: store.support_email || SUPPORT_EMAIL, to: to.trim(),
    ...message, subject: tag(`[Test] ${message.subject}`, deployment),
  }, { signal: AbortSignal.timeout(15_000) });
  if (error) throw new HttpError(502, "The test email couldn't be sent. Please try again in a minute.");
}

/** Why a sale's email can't go out right now: nobody is told about an offer they can't use yet, or any more. */
export async function campaignSaleBlock(storeId: string, saleId: string | null | undefined) {
  return saleBlock(await findSale(storeId, saleId));
}
function saleBlock(sale: Sale | null) {
  const state = sale && saleState(sale);
  if (!sale || state === "Running") return null;
  if (state === "Draft") return `Start the sale "${sale.name}" first. Until then its code doesn't work.`;
  if (state === "Scheduled") return `"${sale.name}" hasn't begun yet. Send this once it has, so the code works when people open the email.`;
  return `"${sale.name}" is over, so this email can't go out any more.`;
}

/**
 * Sends the campaign to everyone on the audience who hasn't had it yet, up to 1,000 per press. Returns
 * how many went out now, how many have it in total, and how many are still waiting.
 */
export async function sendCampaign(id: unknown, storeId: string) {
  const campaign = await findCampaign(id, storeId);
  if (campaign.status === "sent") throw new HttpError(409, "This campaign has already gone out.");
  const sale = await findSale(storeId, campaign.sale_id), blocked = saleBlock(sale);
  if (blocked) throw new HttpError(409, blocked);
  const review = await campaignReview(campaign, storeId);
  const db = getSupabase();
  const [everyone, already] = await Promise.all([
    audience(storeId),
    db.from("email_campaign_sends").select("subscriber_id").eq("campaign_id", campaign.id).limit(100_000),
  ]);
  if (already.error) throw new HttpError(503, "The campaign could not be sent just now.");
  const done = new Set(((already.data ?? []) as { subscriber_id: string }[]).map((row) => row.subscriber_id));
  const people = everyone.filter((person) => inAudience(person.segment, campaign.audience ?? null));
  const { resend, deployment } = mailer();
  // Outside production, only addresses on the allowlist are ever emailed.
  const reachable = people.filter((p) => deployment.production || emailAllowed(p.email, deployment.emailAllowlist));
  const store = await getStore(storeId);
  const sender = await senderFor(campaign, store.name, storeId);
  const own = await ownSenders(storeId);
  const eligible = own ? reachable.filter((p) => done.has(p.id) || own(sender(p.shops).id)) : reachable;
  if (own && reachable.length && !eligible.length) throw new HttpError(409, NO_SENDER);
  const waiting = eligible.filter((p) => !done.has(p.id));
  if (!waiting.length && !done.size)
    throw new HttpError(409, campaign.audience
      ? "Nobody on the lists you chose can receive this yet. Choose another list, or wait for subscribers to confirm."
      : "Nobody can receive this yet. Subscribers appear here once they confirm they want your emails.");
  await db.from("email_campaigns").update({ status: "sending", recipients: eligible.length, ...(sale && !campaign.sale_facts ? { sale_facts: saleSaid(sale) } : {}), updated_at: new Date().toISOString() }).eq("id", campaign.id).eq("store_id", storeId);
  const showcase = await showcaseProducts(campaign.product_ids ?? [], storeId);
  const linked = tagCampaignLinks(campaign, showcase, [], review);
  const products = linked.products;
  const app = getEnv().APP_URL;
  let sentNow = 0;
  /** Why some people are still waiting, when it is more than the time one press has. */
  let held: string | undefined;
  /** People who unsubscribed while this was going out: they are never sent it, so they aren't waiting either. */
  let left = 0, today = 0;
  if (own) {
    const allowance = new Map<string, number>(), refused = new Set<string>();
    for (const from of new Set(waiting.flatMap((p) => own(sender(p.shops).id) ?? []))) allowance.set(from.id, await allowanceLeft(from));
    await paced(waiting.slice(0, PER_REQUEST), (await marketingState()).perSecond, Date.now() + 45_000, async (person) => {
      const { id: shop, name } = sender(person.shops), from = own(shop)!;
      if (refused.has(from.id)) return true;
      const room = allowance.get(from.id) ?? 0;
      if (room <= 0) { held = "This shop has reached its sending limit for today. New domains start small so inboxes learn to trust them. Continue tomorrow."; return true; }
      allowance.set(from.id, room - 1);
      const { result } = await deliver(from, person, (sendId) => buildCampaignEmail(linked.campaign, name, unsubscribeUrl(person.unsubscribe_token, shop, sendId), products, from.postal_address, linked.review), { campaign_id: campaign.id });
      if (result === "today" || result === "unsubscribed") { allowance.set(from.id, room); if (result === "today") today++; else left++; return true; }
      if (result === "later" || result === "stop") {
        allowance.set(from.id, room);
        held = result === "later" ? "The email service asked us to slow down. Continue in a few minutes." : "The email service refused this shop's emails. Check Email senders, then continue.";
        if (result === "stop") refused.add(from.id);
        return result === "stop";
      }
      // If this fails, email_sends still keeps a second copy from going out.
      await db.from("email_campaign_sends").upsert([{ campaign_id: campaign.id, subscriber_id: person.id }], { onConflict: "campaign_id,subscriber_id", ignoreDuplicates: true });
      sentNow++;
      return true;
    });
  } else for (let start = 0; start < Math.min(waiting.length, PER_REQUEST); start += BATCH) {
    // The same last check as every other marketing email (lib/marketing-send.ts), a few people at a time.
    const group: Recipient[] = [], had: Recipient[] = [], batch = waiting.slice(start, Math.min(start + BATCH, PER_REQUEST));
    for (let at = 0; at < batch.length; at += 10) await Promise.all(batch.slice(at, at + 10).map(async (person) => {
      const { result } = await claimEmail(campaignSendId(campaign.id, person.id), { storeId, storefrontId: sender(person.shops).id, senderId: null }, person.id, { campaign_id: campaign.id });
      if (result === "ok") group.push(person);
      else if (result === "duplicate") had.push(person);
      else if (result === "today") today++;
      else left++;
    }));
    group.sort((a, b) => a.id.localeCompare(b.id));
    if (had.length) {
      await db.from("email_campaign_sends").upsert(had.map((person) => ({ campaign_id: campaign.id, subscriber_id: person.id })), { onConflict: "campaign_id,subscriber_id", ignoreDuplicates: true });
      sentNow += had.length;
    }
    if (!group.length) continue;
    const sendIds = group.map((person) => campaignSendId(campaign.id, person.id));
    const { error } = await resend.batch.send(group.map((person) => {
      const { id: shop, name } = sender(person.shops), sendId = campaignSendId(campaign.id, person.id);
      const message = buildCampaignEmail(linked.campaign, name, unsubscribeUrl(person.unsubscribe_token, shop, sendId), products, null, linked.review);
      const oneClick = new URL("/api/unsubscribe", app);
      oneClick.searchParams.set("token", person.unsubscribe_token);
      oneClick.searchParams.set("e", sendId);
      return {
        from: `${senderName(name)} <${ORDERS_EMAIL}>`, to: person.email, replyTo: store.support_email || SUPPORT_EMAIL, ...message, subject: tag(message.subject, deployment),
        headers: { "List-Unsubscribe": `<${oneClick.toString()}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      };
    }), { idempotencyKey: `campaign-${campaign.id}-${createHash("sha256").update(sendIds.join()).digest("hex").slice(0, 32)}` });
    if (error) {
      // Not sent: forget the attempt, so the next press can try these people again.
      await db.from("email_sends").delete().in("id", sendIds);
      if (!sentNow) throw new HttpError(502, "Your email provider refused the send. Check your sending limit and try again.");
      break;
    }
    const { error: recordError } = await db.from("email_campaign_sends").upsert(
      group.map((person) => ({ campaign_id: campaign.id, subscriber_id: person.id })), { onConflict: "campaign_id,subscriber_id", ignoreDuplicates: true });
    await db.from("email_sends").update({ status: "sent" }).in("id", sendIds).eq("status", "sending");
    if (recordError) throw new HttpError(503, "Emails went out but couldn't be recorded. Don't press Send again; reload in a minute.");
    sentNow += group.length;
  }
  const total = done.size + sentNow;
  const remaining = Math.max(0, waiting.length - sentNow - left);
  if (today && !held) held = `${today === 1 ? "1 person has" : `${today} people have`} already had an email from this shop in the last 24 hours. Continue tomorrow to reach ${today === 1 ? "them" : "the rest"}.`;
  await db.from("email_campaigns").update({
    status: remaining ? "sending" : "sent", sent_count: total, recipients: eligible.length,
    ...(remaining ? {} : { sent_at: new Date().toISOString() }), updated_at: new Date().toISOString(),
  }).eq("id", campaign.id).eq("store_id", storeId);
  return { sentNow, total, remaining, ...(remaining && held ? { held } : {}) };
}
