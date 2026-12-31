import "server-only";
import { randomUUID } from "node:crypto";
import { getSupabase } from "./supabase";
import { getEnv } from "./env";
import { HttpError, validHttps } from "./http";
import { requireApp, appInstalled } from "./workspace-apps";
import { ownStorefront, shopIdentity, type ShopIdentity } from "./shop-identity";
import { EMAIL_SANS, escapeHtml, shopEmail } from "./shop-email";
import { bodyEmailHtml, bodyText, parseBody } from "./email-rich-text";
import { emailButton } from "./email-button";
import { restoreLink } from "./bag-links";
import { loadShelf, pickProducts, type Shelf } from "./email-picks";
import { hashToken, issueToken, MAX_DOWNLOADS, TOKEN_LIFETIME_DAYS } from "./tokens";
import { emailReviews, type EmailReview } from "./review-marketing";
import { parseReviewRef, refKey } from "./review-refs";
import { productCard, productLine, reviewCard, reviewLine, showcaseProducts, tagCampaignLinks, workspaceBrands, type ShowcaseProduct } from "./campaigns";
import { describeDiscount, listDiscountCodes } from "./discount-codes";
import { unsubscribeUrl, type Subscriber } from "./subscribers";
import { findSender, listSenders, ownShop, senderReady } from "./email-senders";
import { marketingState } from "./ses";
import { allowanceLeft, deliver, deliverTest, mayEmail, paced, suppressedEmails, type Message } from "./marketing-send";
import { liveProducts } from "./site-products";
import { STORE_UUID } from "./storefront-paths";
import {
  AUTO_PRODUCT, BODY_LIMIT, fillText, isSeries, MAX_DELAY_MINUTES, MAX_STEPS, NO_RESULTS, offersIn, OWN_SHOP, PREVIEW_LIMIT, QUIET_DAYS, SERIES, SERIES_KEYS, starterSteps, SUBJECT_LIMIT,
  type SeriesKey, type SeriesResults, type AutomationStep, type EmailAutomation, type EmailEnrolment, type EmailSend, type EmailSender, type StepDraft,
} from "./email-automations-shared";
import type { CatalogProduct, Checkout } from "./catalog.types";
import type { Order } from "./database.types";

// Email Automations (the app at /admin/automations): up to four series of emails per shop, each on the person's
// own clock. A confirmed sign-up starts the welcome series, once for good. A bag left at checkout starts the
// unfinished-checkout one (lib/bag-follow-up.ts); orders and long silences start the other two, read from the
// orders themselves by start_email_series. A job every few minutes sends whatever has come due from the shop's
// own address. Nothing is sent to anyone who hasn't agreed, has unsubscribed, bounced or complained, or has had
// another marketing email from the same shop in the last 24 hours, and all of it starts switched off.

type StepContent = Pick<AutomationStep, "subject" | "preview_text" | "body" | "button_label" | "button_url" | "product_id" | "discount_code" | "file_product_id" | "review">;
/** What the emails of one workspace can use: live products, files to give away, codes that work. */
export type Ingredients = {
  products: Map<string, ShowcaseProduct>; files: Map<string, string>;
  codes: Map<string, { usable: boolean; label: string; scope?: string; storefrontId?: string | null; percent?: number | null }>;
  /** What the shop sells, when an email chooses products for each person. */
  shelf?: Shelf;
  /** Buyers' reviews of this shop's products that may be used right now, by refKey. */
  reviews?: Map<string, EmailReview>;
};
/** What was in the bag, for the unfinished-checkout emails. No prices: they may have changed since. */
export type BagView = { lines: { name: string; label: string; quantity: number }[]; link: string };
export function seriesOf(raw: unknown): SeriesKey {
  if (raw === undefined) return "signup";
  if (!isSeries(raw)) throw new HttpError(400, "Choose a series.");
  return raw;
}

/** Only what these emails mention is looked up, so a plain email costs nothing. */
export async function ingredients(storeId: string, storefrontId: string | null, steps: Pick<StepContent, "product_id" | "discount_code" | "file_product_id" | "review">[]): Promise<Ingredients> {
  const chosen = (key: "product_id" | "file_product_id") => [...new Set(steps.flatMap((s) => s[key] ?? []))].filter((id) => id !== AUTO_PRODUCT);
  const products = chosen("product_id"), files = chosen("file_product_id");
  const refs = steps.flatMap((s) => s.review ?? []);
  const [live, digital, codes, shelf, reviews] = await Promise.all([
    products.length ? showcaseProducts(products, storeId) : [],
    files.length ? getSupabase().from("products").select("*").eq("store_id", storeId).eq("kind", "digital").in("id", files).not("storage_path", "is", null).is("deleted_at", null) : { data: [], error: null },
    steps.some((s) => s.discount_code) ? listDiscountCodes(storeId) : [],
    steps.some((s) => s.product_id === AUTO_PRODUCT) ? loadShelf(storeId, storefrontId) : undefined,
    // An email whose review can't be used (or read) goes out without it, never with other words in its place.
    refs.length ? emailReviews(storeId, refs).catch(() => []) : [],
  ]);
  if (digital.error) throw new HttpError(503, "Your products could not be loaded.");
  return {
    products: new Map(live.map((p) => [p.id, p])),
    files: new Map(((digital.data ?? []) as CatalogProduct[]).map((p) => [p.id, p.name])),
    codes: new Map(codes.map((c) => [c.code, { usable: c.usable, label: describeDiscount(c), scope: c.scope, storefrontId: c.storefront_id, percent: c.percent_off }])),
    ...(shelf ? { shelf } : {}),
    reviews: new Map(reviews.flatMap((review, i) => (review && review.storefrontId === storefrontId ? [[refKey(refs[i]), review] as const] : []))),
  };
}

/** Why an email can't go out as it is; null when it can. An email with a problem waits rather than going out broken. */
export function stepProblem(step: StepContent, has: Ingredients, storefrontId: string | null = null): string | null {
  if (step.discount_code) {
    const code = has.codes.get(step.discount_code);
    if (!code) return `The code ${step.discount_code} no longer exists.`;
    if (code.scope && code.scope !== "all" && (!storefrontId || code.storefrontId !== storefrontId)) return `The code ${step.discount_code} doesn't work in this shop.`;
    if (!code.usable) return `The code ${step.discount_code} has expired or is switched off.`;
  }
  if ([step.body, step.subject, step.preview_text].some((part) => part?.includes("{code}"))) { if (!step.discount_code) return "It mentions {code}, but no discount code is chosen."; }
  if (step.product_id === AUTO_PRODUCT) { if (!has.shelf?.products.length) return "This shop has no published products to show yet."; }
  else if (step.product_id && !has.products.has(step.product_id)) return "The product it shows isn't published any more.";
  if (step.file_product_id && !has.files.has(step.file_product_id)) return "The file it sends is no longer available.";
  if (!step.button_label !== !step.button_url) return `The button needs ${step.button_label ? "a link" : "some text"}.`;
  if (/\[Write [^\]]*\]/.test(step.body)) return "It still has a [Write …] part for you to fill in.";
  return null;
}

/** An offer promised in the words that no code backs up. Checked before a series is switched on, or changed while it is. */
export function offerProblem(step: StepContent, has: Ingredients): string | null {
  const offers = offersIn([step.subject, step.preview_text, step.body].filter(Boolean).join("\n"));
  if (!offers.length) return null;
  if (!step.discount_code) return `It says “${offers[0].text}”, but no discount code is chosen. Choose the code that gives it, or take the offer out.`;
  const percent = has.codes.get(step.discount_code)?.percent, wrong = percent ? offers.find((o) => o.percent !== null && o.percent !== percent) : undefined;
  return wrong ? `It says “${wrong.text}”, but ${step.discount_code} takes ${percent}% off.` : null;
}
function refuseProblems(steps: StepContent[], has: Ingredients, storefrontId: string | null) {
  steps.forEach((step, i) => { const problem = stepProblem(step, has, storefrontId) ?? offerProblem(step, has); if (problem) throw new HttpError(409, `Email ${i + 1}: ${problem}`); });
}

/** One automation email in the shop's own look. `fileUrl` is the person's private link. */
export function buildAutomationEmail(step: StepContent, shop: ShopIdentity, has: Ingredients, { unsubscribe, postalAddress, fileUrl, picks = [], bag }: {
  unsubscribe: string; postalAddress: string; fileUrl: string | null;
  /** Products chosen for this person, when the email chooses by itself. */
  picks?: ShowcaseProduct[]; bag?: BagView | null;
}): Message {
  const code = step.discount_code, offer = code ? has.codes.get(code) : null;
  const fill = (text: string) => fillText(text, shop.name, code), subject = fill(step.subject);
  const blocks = parseBody(step.body), paragraphs = bodyText(blocks, fill);
  const picked = step.product_id ? has.products.get(step.product_id) : undefined;
  const linked = tagCampaignLinks({ subject, button_url: step.button_url }, picked ? [picked] : picks, bag ? [shop.url, bag.link] : [shop.url], step.review ? has.reviews?.get(refKey(step.review)) : null);
  const products = linked.products, buttonUrl = linked.campaign.button_url;
  const bagLink = bag ? tagCampaignLinks({ subject, button_url: bag.link }, [], [bag.link]).campaign.button_url! : "";
  const limited = !!offer?.scope && offer.scope !== "all", onWhat = offer?.scope === "collection" || offer?.scope === "products" ? " selected products" : "";
  const file = step.file_product_id ? has.files.get(step.file_product_id) : null;
  const address = postalAddress.split("\n").join(", ");
  const why = `You're getting this because you signed up to hear from ${shop.name}.`;
  const html = shopEmail(shop, {
    title: subject, heading: subject, whole: true,
    preheader: step.preview_text ? fill(step.preview_text) : (paragraphs.find((p) => p.length > 12) ?? paragraphs[0] ?? "").replace(/\s+/g, " ").slice(0, 120),
    body: [
      bodyEmailHtml(blocks, fill),
      bag ? `<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;border-top:1px solid #e7e5e4">${bag.lines.map((l) => `<tr><td style="padding:12px 0;border-bottom:1px solid #e7e5e4;font-family:${EMAIL_SANS};font-size:15px;line-height:22px;color:#171717"><strong>${escapeHtml(l.name)}</strong>${l.label ? `<span style="display:block;font-size:14px;line-height:20px;color:#525252">${escapeHtml(l.label)}</span>` : ""}</td><td align="right" valign="top" style="padding:12px 0;border-bottom:1px solid #e7e5e4;font-family:${EMAIL_SANS};font-size:14px;line-height:22px;color:#525252">× ${l.quantity}</td></tr>`).join("")}</table>` : "",
      code ? `<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="margin:8px 0 20px"><tr><td align="center" bgcolor="#fafaf9" style="background-color:#fafaf9;border:1px dashed #a8a29e;border-radius:12px;padding:18px 16px;font-family:${EMAIL_SANS};text-align:center">${offer ? `<span style="display:block;font-size:14px;line-height:20px;color:#525252">${escapeHtml(offer.label + onWhat)} with code</span>` : ""}<strong style="font-size:22px;line-height:30px;letter-spacing:1px;color:#171717">${escapeHtml(code)}</strong>${limited ? `<span style="display:block;font-size:14px;line-height:20px;color:#525252">Enter it in your bag before you check out.</span>` : ""}</td></tr></table>` : "",
      file && fileUrl ? `${emailButton("Download it now", fileUrl, { color: shop.accent })}<p style="margin:0 0 16px;font-size:14px;line-height:22px">${escapeHtml(file)}. This link works for ${TOKEN_LIFETIME_DAYS} days and up to ${MAX_DOWNLOADS} downloads.</p>` : "",
      bag ? emailButton("Return to your bag", bagLink, { color: shop.accent }) : "",
      ...products.map((product) => productCard(product, shop.accent)),
      linked.review ? reviewCard(linked.review) : "",
      step.button_label && buttonUrl ? emailButton(step.button_label, buttonUrl, { color: shop.accent }) : "",
    ].filter(Boolean).join("\n"),
    footer: `${escapeHtml(why)}<br><a style="color:#6b6b6b" href="${escapeHtml(unsubscribe)}">Unsubscribe</a><br><br>${escapeHtml(shop.name)}<br>${escapeHtml(address)}`,
  });
  const text = [
    ...paragraphs, bag ? `${bag.lines.map((l) => `- ${l.quantity} × ${l.name}${l.label ? ` (${l.label})` : ""}`).join("\n")}\n\nReturn to your bag: ${bagLink}` : "",
    code ? `${offer ? `${offer.label}${onWhat} with code ` : "Code: "}${code}${limited ? ". Enter it in your bag before you check out." : ""}` : "", file && fileUrl ? `Download ${file}: ${fileUrl}` : "",
    ...products.map(productLine), linked.review ? reviewLine(linked.review) : "", step.button_label && buttonUrl ? `${step.button_label}: ${buttonUrl}` : "",
    `${why} Unsubscribe: ${unsubscribe}\n${shop.name}, ${address}`,
  ].filter(Boolean).join("\n\n");
  return { subject, html, text };
}

export type StepView = StepDraft & { sent: number; clicked: number; problem: string | null };
export type AutomationView = {
  series: SeriesKey; enabled: boolean; stopOnPurchase: boolean; quietDays: number; steps: StepView[]; active: number; finished: number;
  /** Win back: how many people have already been quiet that long, so would be written to first. */
  due: number | null; results: SeriesResults; updatedAt: string;
};
export type SeriesSummary = {
  series: SeriesKey; saved: boolean; enabled: boolean; delays: number[]; quietDays: number; problem: string | null; active: number; results: SeriesResults;
};

export async function findAutomation(storeId: string, storefrontId: string | null, series: SeriesKey = "signup"): Promise<EmailAutomation | null> {
  const query = getSupabase().from("email_automations").select("*").eq("store_id", storeId).eq("trigger", series);
  const { data, error } = await (storefrontId ? query.eq("storefront_id", storefrontId) : query.is("storefront_id", null)).maybeSingle();
  if (error) throw new HttpError(503, "Your automations could not be loaded.");
  return data as EmailAutomation | null;
}
async function stepsOf(automationId: string): Promise<AutomationStep[]> {
  const { data, error } = await getSupabase().from("email_automation_steps").select("*").eq("automation_id", automationId).order("position");
  if (error) throw new HttpError(503, "Your automations could not be loaded.");
  return (data ?? []) as AutomationStep[];
}

type ResultRow = { automation_id: string; step_id: string } & SeriesResults;
async function resultRows(storeId: string): Promise<ResultRow[]> {
  const { data, error } = await getSupabase().rpc("email_series_results", { p_store_id: storeId });
  if (error) throw new HttpError(503, "The results could not be loaded.");
  return (data ?? []) as ResultRow[];
}
function addUp(rows: ResultRow[]): SeriesResults {
  return rows.reduce<SeriesResults>((sum, row) => {
    const revenue = { ...sum.revenue };
    for (const [currency, amount] of Object.entries(row.revenue ?? {})) revenue[currency] = (revenue[currency] ?? 0) + Number(amount);
    return { sent: sum.sent + Number(row.sent), clicked: sum.clicked + Number(row.clicked), orders: sum.orders + Number(row.orders), unsubscribed: sum.unsubscribed + Number(row.unsubscribed), revenue };
  }, NO_RESULTS);
}
const peopleIn = async (automationId: string, status: EmailEnrolment["status"]) =>
  (await getSupabase().from("email_enrolments").select("id", { count: "exact", head: true }).eq("automation_id", automationId).eq("status", status)).count ?? 0;

/** One of a shop's series for its editor, or null when it hasn't been saved yet. */
export async function automationView(storeId: string, storefrontId: string | null, series: SeriesKey = "signup"): Promise<AutomationView | null> {
  const automation = await findAutomation(storeId, storefrontId, series);
  if (!automation) return null;
  const steps = await stepsOf(automation.id), quietDays = automation.quiet_days ?? QUIET_DAYS.usual;
  const [has, active, finished, rows, due] = await Promise.all([
    ingredients(storeId, storefrontId, steps), peopleIn(automation.id, "active"), peopleIn(automation.id, "finished"), resultRows(storeId),
    series === "win_back" && !automation.enabled ? quietPeople(storeId, storefrontId, automation.id, quietDays) : null,
  ]);
  const mine = rows.filter((row) => row.automation_id === automation.id);
  return {
    series, enabled: automation.enabled, stopOnPurchase: automation.stop_on_purchase, quietDays, active, finished, due, results: addUp(mine), updatedAt: automation.updated_at,
    steps: steps.map((s) => {
      const row = mine.find((r) => r.step_id === s.id);
      return {
        id: s.id, delayMinutes: s.delay_minutes, subject: s.subject, previewText: s.preview_text ?? "", body: s.body, buttonLabel: s.button_label ?? "", buttonUrl: s.button_url ?? "",
        productId: s.product_id ?? "", discountCode: s.discount_code ?? "", fileProductId: s.file_product_id ?? "", review: s.review ?? null,
        sent: Number(row?.sent ?? 0), clicked: Number(row?.clicked ?? 0), problem: stepProblem(s, has, storefrontId) ?? offerProblem(s, has),
      };
    }),
  };
}

async function quietPeople(storeId: string, storefrontId: string | null, automationId: string, days: number) {
  const { data, error } = await getSupabase().rpc("win_back_people", { p_store_id: storeId, p_storefront_id: storefrontId, p_automation_id: automationId, p_days: days });
  if (error) throw new HttpError(503, "Your subscribers could not be loaded.");
  return (data ?? []).length;
}

/** Every series of the given shops, for the Automations list and the assistant connection. */
export async function seriesSummaries(storeId: string, shopIds: (string | null)[]): Promise<Map<string | null, SeriesSummary[]>> {
  const [found, rows] = await Promise.all([getSupabase().from("email_automations").select("*").eq("store_id", storeId), resultRows(storeId)]);
  if (found.error) throw new HttpError(503, "Your automations could not be loaded.");
  const automations = (found.data ?? []) as EmailAutomation[];
  return new Map(await Promise.all(shopIds.map(async (shop) => [shop, await Promise.all(SERIES_KEYS.map(async (series): Promise<SeriesSummary> => {
    const automation = automations.find((a) => a.trigger === series && a.storefront_id === shop);
    if (!automation) return { series, saved: false, enabled: false, delays: SERIES[series].starter.map(([, delay]) => delay), quietDays: QUIET_DAYS.usual, problem: null, active: 0, results: NO_RESULTS };
    const steps = await stepsOf(automation.id);
    const [has, active] = await Promise.all([ingredients(storeId, shop, steps), peopleIn(automation.id, "active")]);
    const at = steps.findIndex((s) => stepProblem(s, has, shop) ?? offerProblem(s, has));
    return {
      series, saved: steps.length > 0, enabled: automation.enabled, delays: steps.map((s) => s.delay_minutes), quietDays: automation.quiet_days ?? QUIET_DAYS.usual, active,
      problem: at < 0 ? null : `Email ${at + 1}: ${stepProblem(steps[at], has, shop) ?? offerProblem(steps[at], has)}`, results: addUp(rows.filter((r) => r.automation_id === automation.id)),
    };
  }))] as const)));
}

/** The ready drafts of a series nobody has saved yet, with what each still needs. */
export async function starterView(storeId: string, storefrontId: string | null, series: SeriesKey): Promise<StepView[]> {
  const shop = await shopIdentity(storeId, storefrontId), drafts = starterSteps(series, shop.url, randomUUID), steps = drafts.map((d, i) => parseStep(d, `Email ${i + 1}`));
  const has = await ingredients(storeId, storefrontId, steps);
  return drafts.map((d, i) => ({ ...d, sent: 0, clicked: 0, problem: stepProblem(steps[i], has, storefrontId) ?? offerProblem(steps[i], has) }));
}

/** What follows a sign-up on each of the workspace's shops, for the places that collect email addresses. */
export type FollowUps = Record<string, { name: string; canSend: boolean; on: SeriesKey[]; quietDays: number }>;
export async function followUps(storeId: string): Promise<FollowUps> {
  const [shops, installed, state, senders, found] = await Promise.all([
    sendingShops(storeId), appInstalled(storeId, "email_automations"), marketingState(), listSenders(storeId),
    getSupabase().from("email_automations").select("*").eq("store_id", storeId).eq("enabled", true),
  ]);
  if (found.error) throw new HttpError(503, "Your automations could not be loaded.");
  const on = installed ? (found.data ?? []) as EmailAutomation[] : [];
  return Object.fromEntries(shops.map((shop) => {
    const id = shop.id === OWN_SHOP ? null : shop.id, mine = on.filter((a) => a.storefront_id === id);
    return [shop.id, {
      name: shop.name, canSend: state.state === "live" && senderReady(senders.find((s) => s.storefront_id === id)),
      on: SERIES_KEYS.filter((key) => mine.some((a) => a.trigger === key)), quietDays: mine.find((a) => a.trigger === "win_back")?.quiet_days ?? QUIET_DAYS.usual,
    }];
  }));
}

const text = (value: unknown) => (typeof value === "string" ? value.replace(/\r\n/g, "\n").trim() : "");
type ParsedStep = StepContent & { id: string; delay_minutes: number };

/** `loose` is for the live preview: it shows what is there, however unfinished. */
export function parseStep(raw: unknown, label: string, loose = false): ParsedStep {
  const step = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const fail = (message: string) => { if (!loose) throw new HttpError(400, `${label}: ${message}`); };
  const subject = text(step.subject).replace(/\s+/g, " "), body = text(step.body), button_label = text(step.buttonLabel);
  const preview_text = text(step.previewText).replace(/\s+/g, " ");
  let button_url = text(step.buttonUrl);
  const delay = Number(step.delayMinutes ?? 0);
  if (typeof step.id !== "string" || !STORE_UUID.test(step.id)) fail("reload the page and try again.");
  if (!Number.isInteger(delay) || delay < 0 || delay > MAX_DELAY_MINUTES) fail("choose a wait of up to 90 days.");
  if (!subject || subject.length > SUBJECT_LIMIT) fail(`add a subject of up to ${SUBJECT_LIMIT} characters.`);
  if (!body || body.length > BODY_LIMIT) fail("write the email, up to 10,000 characters.");
  if (preview_text.length > PREVIEW_LIMIT) fail(`keep the preview text to ${PREVIEW_LIMIT} characters or fewer.`);
  if (button_label.length > 40) fail("keep the button label to 40 characters or fewer.");
  if (button_url) {
    try { validHttps(button_url, "The button link"); if (button_url.length > 500) throw new Error(); }
    catch { fail("the button link must be a web address starting with https://."); button_url = ""; }
  }
  const id = (value: unknown) => (typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(value) ? value : null);
  return {
    id: String(step.id), delay_minutes: delay, subject: subject.slice(0, SUBJECT_LIMIT) || "Your subject line", preview_text: preview_text.slice(0, PREVIEW_LIMIT) || null, body: body.slice(0, BODY_LIMIT),
    // A half-written button can be saved; stepProblem keeps the email from going out until it is whole.
    button_label: button_label || null, button_url: button_url || null,
    product_id: id(step.productId), discount_code: id(step.discountCode), file_product_id: id(step.fileProductId), review: parseReviewRef(step.review),
  };
}

export async function saveAutomation(body: Record<string, unknown>, storeId: string) {
  await requireApp(storeId, "email_automations");
  const storefrontId = await ownShop(body.shop, storeId), series = seriesOf(body.series);
  const quiet_days = series === "win_back" ? Number(body.quietDays ?? QUIET_DAYS.usual) : null;
  if (quiet_days !== null && (!Number.isInteger(quiet_days) || quiet_days < QUIET_DAYS.min || quiet_days > QUIET_DAYS.max)) throw new HttpError(400, `Choose between ${QUIET_DAYS.min} and ${QUIET_DAYS.max} days without an order.`);
  const raw = Array.isArray(body.steps) ? body.steps : [];
  if (raw.length > MAX_STEPS) throw new HttpError(400, `A series can have up to ${MAX_STEPS} emails.`);
  const steps = raw.map((step, i) => parseStep(step, `Email ${i + 1}`));
  if (new Set(steps.map((s) => s.id)).size !== steps.length) throw new HttpError(400, "Reload the page and try again.");
  let automation = await findAutomation(storeId, storefrontId, series);
  if (automation?.enabled) {
    if (!steps.length) throw new HttpError(409, "Switch the series off before removing its last email.");
    refuseProblems(steps, await ingredients(storeId, storefrontId, steps), storefrontId);
  }
  if (!automation) {
    const { error } = await getSupabase().from("email_automations").insert({ id: randomUUID(), store_id: storeId, storefront_id: storefrontId, trigger: series, enabled: false, stop_on_purchase: false, quiet_days });
    if (error && error.code !== "23505") throw new HttpError(503, "The series could not be saved.");
    automation = await findAutomation(storeId, storefrontId, series);
    if (!automation) throw new HttpError(503, "The series could not be saved.");
  }
  const { error } = await getSupabase().rpc("save_email_automation", { p_store_id: storeId, p_automation_id: automation.id, p_stop_on_purchase: SERIES[series].alwaysStops || body.stopOnPurchase === true, p_steps: steps });
  if (error) throw new HttpError(503, "The series could not be saved.");
  if (quiet_days !== null && quiet_days !== automation.quiet_days) {
    const saved = await getSupabase().from("email_automations").update({ quiet_days }).eq("id", automation.id).eq("store_id", storeId);
    if (saved.error) throw new HttpError(503, "The series could not be saved.");
  }
  return { automation, steps };
}

/** What a draft that saves itself needs to hear back; the page already has the rest, such as the counts. */
export async function savedSummary({ automation, steps }: Awaited<ReturnType<typeof saveAutomation>>, storeId: string) {
  const [has, now] = await Promise.all([ingredients(storeId, automation.storefront_id, steps), getSupabase().from("email_automations").select("enabled, updated_at").eq("id", automation.id).eq("store_id", storeId).maybeSingle()]);
  const row = now.data as Pick<EmailAutomation, "enabled" | "updated_at"> | null;
  if (now.error || !row) throw new HttpError(503, "Your automations could not be loaded.");
  return { enabled: row.enabled, updatedAt: row.updated_at, problems: Object.fromEntries(steps.map((s) => [s.id, stepProblem(s, has, automation.storefront_id) ?? offerProblem(s, has)])) };
}

export async function switchAutomation(body: Record<string, unknown>, storeId: string) {
  await requireApp(storeId, "email_automations");
  const storefrontId = await ownShop(body.shop, storeId);
  const automation = await findAutomation(storeId, storefrontId, seriesOf(body.series));
  if (!automation) throw new HttpError(409, "Save the series first.");
  if (body.enabled === true) {
    const [state, sender, steps] = await Promise.all([marketingState(), findSender(storeId, storefrontId), stepsOf(automation.id)]);
    if (state.state !== "live") throw new HttpError(503, "Email sending is still being approved for PodStore. Your series is saved, and you can switch it on as soon as that's done.");
    const paused = sender?.status === "paused";
    if (!senderReady(sender)) throw new HttpError(409, paused ? "Sending is paused for this shop. Open Email senders to see why." : "This shop needs its own verified domain before it can send. Set it up under Email senders.");
    if (!steps.length) throw new HttpError(409, "Add at least one email first.");
    refuseProblems(steps, await ingredients(storeId, storefrontId, steps), storefrontId);
  }
  const now = new Date().toISOString();
  const { error } = await getSupabase().from("email_automations").update({ enabled: body.enabled === true, updated_at: now, ...(body.enabled === true && !automation.enabled ? { enabled_at: now } : {}) }).eq("id", automation.id).eq("store_id", storeId);
  if (error) throw new HttpError(503, "The series could not be changed.");
}

// The live preview is drawn after every pause in typing, and a shop's name and logo hardly ever change.
const SHOP_KEPT_MS = 30_000;
const shops = new Map<string, { at: number; shop: ReturnType<typeof shopIdentity> }>();
function rememberedShop(storeId: string, storefrontId: string | null) {
  const key = `${storeId}:${storefrontId}`, kept = shops.get(key);
  if (kept && Date.now() - kept.at < SHOP_KEPT_MS) return kept.shop;
  if (shops.size >= 500) shops.clear();
  const shop = shopIdentity(storeId, storefrontId);
  shops.set(key, { at: Date.now(), shop });
  shop.catch(() => shops.delete(key));
  return shop;
}

/** The email being edited as its subscribers would see it. The links are examples. */
export async function previewStep(body: Record<string, unknown>, storeId: string, shopOf: (storeId: string, storefrontId: string | null) => ReturnType<typeof shopIdentity> = rememberedShop): Promise<Message> {
  await requireApp(storeId, "email_automations");
  const storefrontId = await ownShop(body.shop, storeId), series = seriesOf(body.series);
  const step = parseStep(body.step, "This email", true);
  const [shop, sender, has] = await Promise.all([shopOf(storeId, storefrontId), findSender(storeId, storefrontId), ingredients(storeId, storefrontId, [step])]);
  const shelf = has.shelf ?? (series === "checkout" ? await loadShelf(storeId, storefrontId) : undefined), example = shelf?.products.slice(0, 2) ?? [];
  return buildAutomationEmail(step, shop, has, {
    unsubscribe: unsubscribeUrl("test", shop.id), postalAddress: sender?.postal_address ?? "Your postal address appears here",
    fileUrl: step.file_product_id ? shop.url ?? getEnv().APP_URL : null,
    picks: step.product_id === AUTO_PRODUCT && has.shelf ? await pickProducts(has.shelf, [], new Set()) : [],
    bag: series === "checkout" ? { lines: (example.length ? example.map((p) => p.name) : ["Something from your shop"]).map((name) => ({ name, label: "", quantity: 1 })), link: shop.url ?? getEnv().APP_URL } : null,
  });
}

export async function testStep(body: Record<string, unknown>, to: string | undefined, storeId: string) {
  if (!to) throw new HttpError(400, "Your account has no email address to send a test to.");
  await requireApp(storeId, "email_automations");
  const step = parseStep(body.step, "This email");
  const storefrontId = await ownShop(body.shop, storeId);
  const sender = await findSender(storeId, storefrontId);
  if (!senderReady(sender)) throw new HttpError(409, "Tests are sent from this shop's own domain too, so set that up under Email senders first.");
  await deliverTest(sender, to, await previewStep(body, storeId, shopIdentity));
  return step;
}

// Enrolling

/**
 * Starts the shop's welcome series for someone who has just agreed to its emails. Only ever once: the row
 * stays for good, so leaving and signing up again doesn't start over. Never throws; signing up matters more.
 */
export async function enrolSignup(storeId: string, storefrontId: string | null, subscriberId: string) {
  try {
    if (!(await appInstalled(storeId, "email_automations"))) return;
    const automation = await findAutomation(storeId, storefrontId);
    if (!automation?.enabled) return;
    const now = new Date().toISOString();
    const { error } = await getSupabase().from("email_enrolments").insert({ id: randomUUID(), store_id: storeId, automation_id: automation.id, subscriber_id: subscriberId, status: "active", next_send_at: now });
    if (error && error.code !== "23505") throw new Error(error.message);
  } catch (error) { console.error("Could not start a welcome series", error instanceof Error ? error.message.slice(0, 160) : ""); }
}

// Sending

/** Someone this far behind (a long pause) is let go quietly: a welcome weeks late confuses more than it helps. */
const STALE_DAYS: Record<SeriesKey, number> = { signup: 14, checkout: 3, purchase: 14, win_back: 14 };
/** The email due next: the first one after the furthest this person has got, so reordering never repeats any. */
export function nextStep(steps: AutomationStep[], sentStepIds: Set<string>) {
  const furthest = Math.max(-1, ...steps.filter((s) => sentStepIds.has(s.id)).map((s) => s.position));
  return steps.find((s) => s.position > furthest && !sentStepIds.has(s.id)) ?? null;
}

type PastOrder = Pick<Order, "id" | "product_id" | "cart_snapshot" | "created_at" | "cancelled_at" | "refunded_amount" | "review_requested_at" | "stripe_session_id">;
/** Everything someone has ordered from one shop, newest first. */
export async function ordersFrom(shop: Pick<EmailAutomation, "store_id" | "storefront_id">, email: string, since?: string): Promise<PastOrder[]> {
  const db = getSupabase();
  let query = db.from("orders").select("id, product_id, cart_snapshot, created_at, cancelled_at, refunded_amount, review_requested_at, stripe_session_id").eq("store_id", shop.store_id).ilike("email", email.replace(/[\\%_]/g, "\\$&"));
  if (since) query = query.gte("created_at", since);
  const { data, error } = await query.order("created_at", { ascending: false }).limit(200);
  if (error) throw new Error("Could not read orders");
  const orders = (data ?? []) as PastOrder[];
  if (!orders.length) return [];
  const { data: products } = await db.from("products").select("id, storefront_id").eq("store_id", shop.store_id).in("id", orders.map((o) => o.product_id));
  const shopOf = new Map(((products ?? []) as { id: string; storefront_id: string | null }[]).map((p) => [p.id, p.storefront_id]));
  return orders.filter((o) => (o.cart_snapshot?.storefrontId ?? shopOf.get(o.product_id) ?? null) === shop.storefront_id);
}
const itemsOf = (order: PastOrder) => order.cart_snapshot?.lines?.map((l) => l.productId) ?? [order.product_id];

/** The bag someone left, as it can still be bought; "paid" once it has been, null when nothing in it is for sale any more. */
async function leftBag(automation: EmailAutomation, checkoutId: string, live: Set<string>): Promise<{ since: string; bag: BagView } | "paid" | null> {
  const db = getSupabase();
  const { data, error } = await db.from("checkouts").select("*").eq("id", checkoutId).eq("store_id", automation.store_id).maybeSingle();
  if (error) throw new Error("Could not read a bag");
  const checkout = data as Checkout | null;
  if (!checkout?.cart_snapshot) return null;
  // Paid under any address: people often type a different one at the till.
  if (checkout.stripe_session_id) {
    const paid = await db.from("orders").select("id").eq("stripe_session_id", checkout.stripe_session_id).limit(1);
    if (paid.error) throw new Error("Could not read orders");
    if (paid.data?.length) return "paid";
  }
  const lines = checkout.cart_snapshot.lines.filter((l) => live.has(l.productId)).map((l) => ({ name: l.name, label: l.label, quantity: l.quantity }));
  return lines.length ? { since: checkout.created_at, bag: { lines, link: await restoreLink(checkout) } } : null;
}

type Series = { automation: EmailAutomation; steps: AutomationStep[]; sender: EmailSender; shop: ShopIdentity; has: Ingredients; allowance: { left: number }; /** Products on sale, for bags. */ live: Set<string>; /** The shop's unfinished-checkout series, which goes before the others. */ bagSeries: string | null };

async function loadSeries(automationId: string, allowances: Map<string, { left: number }>): Promise<Series | null> {
  const { data } = await getSupabase().from("email_automations").select("*").eq("id", automationId).maybeSingle();
  const automation = data as EmailAutomation | null;
  if (!automation?.enabled) return null;
  // A deleted shop never writes to anyone again.
  if (automation.storefront_id && !(await ownStorefront(automation.storefront_id, automation.store_id))) return null;
  const sender = await findSender(automation.store_id, automation.storefront_id);
  if (!senderReady(sender)) return null;
  const steps = await stepsOf(automation.id);
  const [shop, has, live, bags] = await Promise.all([
    shopIdentity(automation.store_id, automation.storefront_id), ingredients(automation.store_id, automation.storefront_id, steps),
    automation.trigger === "checkout" ? liveProducts(automation.store_id) : [], automation.trigger === "checkout" ? null : findAutomation(automation.store_id, automation.storefront_id, "checkout"),
  ]);
  if (!allowances.has(sender.id)) allowances.set(sender.id, { left: await allowanceLeft(sender) });
  return { automation, steps, sender, shop, has, allowance: allowances.get(sender.id)!, live: new Set(live.map((p) => p.id)), bagSeries: bags?.enabled ? bags.id : null };
}

/** Handles one person whose turn may have come. Returns whether an email went out, and whether their shop must stop for now. */
async function advance(enrolment: EmailEnrolment, series: Series): Promise<"sent" | "none" | "stop"> {
  const db = getSupabase(), { automation, steps, sender, shop, has, allowance } = series, trigger = automation.trigger;
  const settle = async (values: Partial<EmailEnrolment>) => {
    const { error } = await db.from("email_enrolments").update({ claimed_until: null, ...values }).eq("id", enrolment.id).eq("status", "active");
    if (error) throw new Error("Could not update a series");
  };
  const wait = (ms: number) => settle({ next_send_at: new Date(Date.now() + ms).toISOString() });
  const { data: found, error } = await db.from("subscribers").select("*").eq("id", enrolment.subscriber_id).eq("store_id", automation.store_id).maybeSingle();
  if (error) throw new Error("Could not read a subscriber");
  const person = found as Subscriber | null;
  if (!person?.marketing_consent || person.unsubscribed_at) { await settle({ status: "stopped", stop_reason: "unsubscribed" }); return "none"; }
  // Outside production, anyone off the allowlist is never written to.
  if (!mayEmail(person.email)) { await settle({ status: "finished" }); return "none"; }
  if ((await suppressedEmails(automation.store_id, [person.email])).size) { await settle({ status: "stopped", stop_reason: "bounced" }); return "none"; }
  // The welcome series counts everything it ever sent someone; the others start fresh for each bag, order or quiet spell.
  const history = db.from("email_sends").select("step_id, created_at").eq("automation_id", automation.id).eq("subscriber_id", person.id);
  const { data: sends, error: sendsError } = await (trigger === "signup" ? history : history.eq("enrolment_id", enrolment.id)).order("created_at", { ascending: false });
  if (sendsError) throw new Error("Could not read what was sent");
  const sent = (sends ?? []) as Pick<EmailSend, "step_id" | "created_at">[];
  const done = new Set(sent.flatMap((row) => (row.step_id ? [row.step_id] : [])));
  let step = nextStep(steps, done);
  if (!step) { await settle({ status: "finished" }); return "none"; }
  let due = Date.parse(sent[0]?.created_at ?? enrolment.created_at) + step.delay_minutes * 60_000;
  if (due > Date.now()) { await settle({ next_send_at: new Date(due).toISOString() }); return "none"; }
  if (Date.now() - due > STALE_DAYS[trigger] * 86_400_000) { await settle({ status: "finished" }); return "none"; }
  const stop = async (stop_reason: EmailEnrolment["stop_reason"]) => { await settle({ status: "stopped", stop_reason }); return "none" as const; };
  const occurrence = enrolment.occurrence ?? "once";
  let since = enrolment.created_at, bag: BagView | null = null;
  if (trigger === "checkout") {
    const left = await leftBag(automation, occurrence, series.live);
    if (left === "paid") return stop("purchased");
    if (!left) { await settle({ status: "finished" }); return "none"; }
    since = left.since; bag = left.bag;
  }
  const needsOrders = trigger === "purchase" || steps.some((s) => s.product_id === AUTO_PRODUCT) || automation.stop_on_purchase || SERIES[trigger].alwaysStops;
  const orders = needsOrders ? await ordersFrom(automation, person.email) : [];
  if ((automation.stop_on_purchase || SERIES[trigger].alwaysStops) && orders.some((o) => Date.parse(o.created_at) >= Date.parse(since))) return stop("purchased");
  const bought = trigger === "purchase" ? orders.find((o) => o.id === occurrence) : null;
  if (trigger === "purchase") {
    if (!bought || bought.cancelled_at || (bought.refunded_amount ?? 0) > 0) return stop("cancelled");
    // The review request goes out on its own; a day apart is kinder than both at once.
    const asked = bought.review_requested_at ? Date.parse(bought.review_requested_at) + 86_400_000 : 0;
    if (asked > Date.now()) { await settle({ next_send_at: new Date(asked).toISOString() }); return "none"; }
  }
  // A bag waiting at checkout can't wait; everything else can, when both are due within a day of each other.
  if (series.bagSeries) {
    const { data: first, error: firstError } = await db.from("email_enrolments").select("id").eq("automation_id", series.bagSeries).eq("subscriber_id", person.id).eq("status", "active").lt("next_send_at", new Date(Date.now() + 86_400_000).toISOString()).limit(1);
    if (firstError) throw new Error("Could not read a series");
    if (first?.length) { await wait(3_600_000); return "none"; }
  }
  // Products chosen for this person. With nothing left they haven't bought, that email is passed over.
  let picks: ShowcaseProduct[] = [];
  while (step.product_id === AUTO_PRODUCT && has.shelf?.products.length) {
    picks = await pickProducts(has.shelf, bought ? itemsOf(bought) : orders[0] ? itemsOf(orders[0]) : [], new Set(orders.flatMap(itemsOf)));
    if (picks.length) break;
    done.add(step.id);
    const following = nextStep(steps, done);
    if (!following) { await settle({ status: "finished" }); return "none"; }
    due += following.delay_minutes * 60_000; step = following;
  }
  if (due > Date.now()) { await settle({ next_send_at: new Date(due).toISOString() }); return "none"; }
  if (stepProblem(step, has, automation.storefront_id)) { await wait(6 * 3_600_000); return "none"; }
  if (allowance.left <= 0) { await wait(3_600_000); return "none"; }

  allowance.left--;
  const token = step.file_product_id ? issueToken() : null;
  const fileUrl = token ? new URL("/api/email-file", getEnv().APP_URL) : null;
  fileUrl?.searchParams.set("token", token!.token);
  fileUrl?.searchParams.set("shop", shop.id);
  const content = step;
  const { result, againAt } = await deliver(sender, person, (sendId) => buildAutomationEmail(content, shop, has, {
    unsubscribe: unsubscribeUrl(person.unsubscribe_token, shop.id, sendId), postalAddress: sender.postal_address, fileUrl: fileUrl?.toString() ?? null, picks, bag,
  }), { automation_id: automation.id, step_id: step.id, enrolment_id: enrolment.id },
    token ? { file_product_id: step.file_product_id, file_token_hash: token.hash, file_expires_at: token.expiresAt } : undefined);
  if (result === "unsubscribed" || result === "today" || result === "off") {
    allowance.left++;
    if (result === "unsubscribed") return stop("unsubscribed");
    await wait(againAt ? Math.max(60_000, Date.parse(againAt) - Date.now() + 1_000) : 3_600_000);
    return "none";
  }
  if (result === "later" || result === "stop") { allowance.left++; await wait(result === "later" ? 5 * 60_000 : 3_600_000); return result === "stop" ? "stop" : "none"; }
  const after = nextStep(steps, done.add(step.id));
  if (after) await wait(after.delay_minutes * 60_000); else await settle({ status: "finished" });
  return result === "sent" ? "sent" : "none";
}

/** Sends every automation email that has come due. Runs every few minutes; safe to run twice at once. */
export async function runEmailAutomations(budgetMs = 40_000) {
  const state = await marketingState();
  if (state.state !== "live") return { state: state.state, sent: 0 };
  const deadline = Date.now() + budgetMs;
  // Orders that have arrived and people gone quiet start their series here; a failure never holds back the emails already due.
  const { error: startError } = await getSupabase().rpc("start_email_series", { p_limit: 500 });
  if (startError) console.error("Could not start series", startError.message?.slice(0, 160) ?? "");
  const series = new Map<string, Promise<Series | null>>(), allowances = new Map<string, { left: number }>(), stopped = new Set<string>();
  let sent = 0, handled = 0;
  while (Date.now() < deadline) {
    // The hold outlasts the job's own time limit, so a second run never picks up the same person.
    const { data, error } = await getSupabase().rpc("claim_email_enrolments", { p_limit: 100, p_per_store: 25, p_lease_seconds: 180 });
    if (error) throw new Error("Could not read what is due");
    const batch = (data ?? []) as EmailEnrolment[];
    if (!batch.length) break;
    // One at a time per automation set-up, so a shop's daily limit is read once.
    for (const id of new Set(batch.map((e) => e.automation_id))) if (!series.has(id)) { const loaded = loadSeries(id, allowances); series.set(id, loaded); await loaded.catch(() => null); }
    await paced(batch, state.perSecond, deadline, async (enrolment) => {
      try {
        const found = await series.get(enrolment.automation_id)!;
        if (!found || stopped.has(found.sender.id)) return true;
        handled++;
        const result = await advance(enrolment, found);
        if (result === "sent") sent++;
        if (result === "stop") stopped.add(found.sender.id);
      } catch (failure) { console.error("Automation email failed", failure instanceof Error ? failure.message.slice(0, 160) : ""); }
      return true;
    });
  }
  return { state: state.state, sent, handled };
}

/** One use of the private file link in an automation email; null when it's expired, used up or unknown. */
export async function consumeEmailFile(token: string): Promise<CatalogProduct | null> {
  const db = getSupabase();
  const { data, error } = await db.rpc("consume_email_file", { p_token_hash: hashToken(token), p_max: MAX_DOWNLOADS });
  if (error) throw new Error("Could not check the download");
  const grant = data?.[0];
  if (!grant) return null;
  const { data: product } = await db.from("products").select("*").eq("store_id", grant.store_id).eq("id", grant.product_id).maybeSingle();
  return (product as CatalogProduct | null)?.storage_path ? product as CatalogProduct : null;
}

/** The shops a workspace can send as: its storefronts, and its own shop when it sells products outside them. */
export async function sendingShops(storeId: string): Promise<{ id: string; name: string }[]> {
  const [brands, loose, sender, store] = await Promise.all([
    workspaceBrands(storeId),
    getSupabase().from("products").select("id").eq("store_id", storeId).is("storefront_id", null).is("deleted_at", null).limit(1),
    findSender(storeId, null).catch(() => null), shopIdentity(storeId),
  ]);
  return [...brands, ...(loose.data?.length || sender || !brands.length ? [{ id: OWN_SHOP, name: `${store.name} (single-product stores)` }] : [])];
}
