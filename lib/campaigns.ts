import "server-only";
import { Resend } from "resend";
import { getStore } from "./catalog";
import { senderName } from "./physical-email";
import { getSupabase } from "./supabase";
import { getDeployment, getEnv } from "./env";
import { emailAllowed } from "./deployment-rules";
import { HttpError } from "./http";
import { unsubscribeUrl, validEmail } from "./subscribers";
import { siteProducts } from "./site-products";
import { publicProductUrl } from "./domains";
import type { EmailCampaign } from "./database.types";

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

type Recipient = { id: string; email: string; unsubscribe_token: string };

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
  return { subject, body: text, button_label: buttonLabel || null, button_url: buttonUrl || null, product_ids: productIds as string[] };
}

const money = (amount: number, currency: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency }).format(amount / 100);

/** The live products an email showcases, in the order the owner picked them. Drafts are left out. */
export async function showcaseProducts(ids: string[], storeId: string): Promise<ShowcaseProduct[]> {
  if (!ids.length) return [];
  const app = getEnv().APP_URL;
  const all = await siteProducts(storeId, true);
  const picked = ids.flatMap((id) => all.filter((p) => p.id === id && !p.draft));
  return Promise.all(picked.map(async (p) => ({
    id: p.id, name: p.name, tagline: p.tagline, price: p.price, currency: p.currency,
    image: p.image ? new URL(p.image, app).toString() : null,
    url: await publicProductUrl({ id: p.id, slug: p.slug, kind: p.kind, store_id: storeId, storefront_id: p.storefrontId ?? null }),
  })));
}

/** The email itself: paragraphs from blank lines, an optional button, and the unsubscribe footer. */
export function buildCampaignEmail(
  campaign: Pick<EmailCampaign, "subject" | "body" | "button_label" | "button_url">,
  storeName: string,
  unsubscribe: string,
  products: ShowcaseProduct[] = [],
) {
  const paragraphs = campaign.body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  // Tables, not flexbox: email apps (Outlook especially) only lay out tables reliably.
  const showcase = products.map((p) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;border:1px solid #e5e5e5;border-radius:12px;border-collapse:separate">
<tr>${p.image ? `<td width="140" style="padding:12px;vertical-align:top"><a href="${escape(p.url)}"><img src="${escape(p.image)}" alt="${escape(p.name)}" width="116" style="display:block;width:116px;height:auto;border-radius:8px;border:0"></a></td>` : ""}
<td style="padding:14px 16px;vertical-align:top"><p style="margin:0;font-size:16px;font-weight:700">${escape(p.name)}</p>${p.tagline ? `<p style="margin:4px 0 0;font-size:14px;color:#525252">${escape(p.tagline)}</p>` : ""}${p.price != null ? `<p style="margin:8px 0 0;font-size:15px;font-weight:700">${escape(money(p.price, p.currency))}</p>` : ""}
<p style="margin:12px 0 0"><a style="display:inline-block;background:#171717;color:#fff;padding:9px 16px;border-radius:999px;text-decoration:none;font-size:14px;font-weight:600" href="${escape(p.url)}">Shop now</a></p></td></tr></table>`).join("\n");
  const html = `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#171717;max-width:560px">
${paragraphs.map((p) => `<p>${escape(p).replace(/\n/g, "<br>")}</p>`).join("\n")}
${showcase}
${campaign.button_label && campaign.button_url ? `<p><a style="display:inline-block;background:#171717;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:600" href="${escape(campaign.button_url)}">${escape(campaign.button_label)}</a></p>` : ""}
<p style="font-size:12px;color:#737373;margin-top:32px">You're getting this because you asked to hear from ${escape(storeName)} about new products and offers. <a style="color:#737373" href="${escape(unsubscribe)}">Unsubscribe</a></p>
</div>`;
  const productText = products.map((p) => `\n\n${p.name}${p.price != null ? ` (${money(p.price, p.currency)})` : ""}${p.tagline ? `\n${p.tagline}` : ""}\nShop now: ${p.url}`).join("");
  const text = `${paragraphs.join("\n\n")}${productText}${campaign.button_label && campaign.button_url ? `\n\n${campaign.button_label}: ${campaign.button_url}` : ""}

You're getting this because you asked to hear from ${storeName} about new products and offers. Unsubscribe: ${unsubscribe}`;
  return { subject: campaign.subject, html, text };
}

export async function listCampaigns(storeId: string): Promise<EmailCampaign[]> {
  const { data, error } = await getSupabase().from("email_campaigns").select("*").eq("store_id", storeId).order("created_at", { ascending: false }).limit(100);
  if (error) throw new HttpError(503, "Email campaigns are temporarily unavailable.");
  return (data ?? []) as EmailCampaign[];
}

/** Everyone who said yes to marketing emails and hasn't unsubscribed since. */
async function audience(storeId: string): Promise<Recipient[]> {
  const people: Recipient[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await getSupabase().from("subscribers").select("id, email, unsubscribe_token")
      .eq("store_id", storeId).eq("marketing_consent", true).is("unsubscribed_at", null).order("created_at").range(from, from + 999);
    if (error) throw new HttpError(503, "Your subscribers could not be loaded.");
    people.push(...((data ?? []) as Recipient[]));
    if (!data || data.length < 1000) return people;
  }
}

export async function audienceSize(storeId: string) {
  const { count, error } = await getSupabase().from("subscribers").select("id", { count: "exact", head: true })
    .eq("store_id", storeId).eq("marketing_consent", true).is("unsubscribed_at", null);
  if (error) throw new HttpError(503, "Your subscribers could not be counted.");
  return count ?? 0;
}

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
  const { error } = await getSupabase().from("email_campaigns").delete().eq("id", current.id).eq("store_id", storeId).eq("status", "draft");
  if (error) throw new HttpError(503, "The draft could not be deleted.");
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
  const message = buildCampaignEmail(campaign, store.name, unsubscribeUrl("test"), await showcaseProducts(campaign.product_ids ?? [], storeId));
  const { error } = await resend.emails.send({
    from: `${senderName(store.name)} <orders@mail.veilcode.studio>`, replyTo: store.support_email || "support@veilcode.studio", to: to.trim(),
    ...message, subject: tag(`[Test] ${message.subject}`, deployment),
  }, { signal: AbortSignal.timeout(15_000) });
  if (error) throw new HttpError(502, "The test email couldn't be sent. Please try again in a minute.");
}

/**
 * Sends the campaign to everyone on the audience who hasn't had it yet, up to 1,000 per press. Returns
 * how many went out now, how many have it in total, and how many are still waiting.
 */
export async function sendCampaign(id: unknown, storeId: string) {
  const campaign = await findCampaign(id, storeId);
  if (campaign.status === "sent") throw new HttpError(409, "This campaign has already gone out.");
  const db = getSupabase();
  const [people, already] = await Promise.all([
    audience(storeId),
    db.from("email_campaign_sends").select("subscriber_id").eq("campaign_id", campaign.id).limit(100_000),
  ]);
  if (already.error) throw new HttpError(503, "The campaign could not be sent just now.");
  const done = new Set(((already.data ?? []) as { subscriber_id: string }[]).map((row) => row.subscriber_id));
  const { resend, deployment } = mailer();
  // Outside production, only addresses on the allowlist are ever emailed.
  const eligible = people.filter((p) => deployment.production || emailAllowed(p.email, deployment.emailAllowlist));
  const waiting = eligible.filter((p) => !done.has(p.id));
  if (!waiting.length && !done.size) throw new HttpError(409, "Nobody can receive this yet. Subscribers appear here once they confirm they want your emails.");
  await db.from("email_campaigns").update({ status: "sending", recipients: eligible.length, updated_at: new Date().toISOString() }).eq("id", campaign.id).eq("store_id", storeId);
  const [store, products] = await Promise.all([getStore(storeId), showcaseProducts(campaign.product_ids ?? [], storeId)]);
  const from = `${senderName(store.name)} <orders@mail.veilcode.studio>`;
  const app = getEnv().APP_URL;
  let sentNow = 0;
  for (let start = 0; start < Math.min(waiting.length, PER_REQUEST); start += BATCH) {
    const group = waiting.slice(start, Math.min(start + BATCH, PER_REQUEST));
    const { error } = await resend.batch.send(group.map((person) => {
      const message = buildCampaignEmail(campaign, store.name, unsubscribeUrl(person.unsubscribe_token), products);
      const oneClick = new URL("/api/unsubscribe", app);
      oneClick.searchParams.set("token", person.unsubscribe_token);
      return {
        from, to: person.email, replyTo: store.support_email || "support@veilcode.studio", ...message, subject: tag(message.subject, deployment),
        headers: { "List-Unsubscribe": `<${oneClick.toString()}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      };
    }), { idempotencyKey: `campaign-${campaign.id}-${group[0].id}-${group.length}` });
    if (error) {
      if (!sentNow) throw new HttpError(502, "Your email provider refused the send. Check your sending limit and try again.");
      break;
    }
    const { error: recordError } = await db.from("email_campaign_sends").upsert(
      group.map((person) => ({ campaign_id: campaign.id, subscriber_id: person.id })), { onConflict: "campaign_id,subscriber_id", ignoreDuplicates: true });
    if (recordError) throw new HttpError(503, "Emails went out but couldn't be recorded. Don't press Send again; reload in a minute.");
    sentNow += group.length;
  }
  const total = done.size + sentNow;
  const remaining = Math.max(0, waiting.length - sentNow);
  await db.from("email_campaigns").update({
    status: remaining ? "sending" : "sent", sent_count: total, recipients: eligible.length,
    ...(remaining ? {} : { sent_at: new Date().toISOString() }), updated_at: new Date().toISOString(),
  }).eq("id", campaign.id).eq("store_id", storeId);
  return { sentNow, total, remaining };
}
