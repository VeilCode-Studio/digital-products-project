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
import { hashToken, issueToken, MAX_DOWNLOADS, TOKEN_LIFETIME_DAYS } from "./tokens";
import { productCard, productLine, showcaseProducts, tagCampaignLinks, workspaceBrands, type ShowcaseProduct } from "./campaigns";
import { describeDiscount, listDiscountCodes } from "./discount-codes";
import { unsubscribeUrl, type Subscriber } from "./subscribers";
import { findSender, ownShop, senderReady } from "./email-senders";
import { marketingState } from "./ses";
import { allowanceLeft, deliver, deliverTest, mayEmail, paced, suppressedEmails, type Message } from "./marketing-send";
import { STORE_UUID } from "./storefront-paths";
import {
  BODY_LIMIT, fillText, MAX_DELAY_MINUTES, MAX_STEPS, OWN_SHOP, PREVIEW_LIMIT, SUBJECT_LIMIT,
  type AutomationStep, type EmailAutomation, type EmailEnrolment, type EmailSend, type EmailSender, type StepDraft,
} from "./email-automations-shared";
import type { CatalogProduct } from "./catalog.types";
import type { Order } from "./database.types";

// Email Automations (the app at /admin/automations): a series of emails each new subscriber gets on their own
// clock. Confirming a newsletter sign-up enrols them once, for good (email_enrolments); a job every few
// minutes sends whatever has come due from the shop's own address. Nothing is sent to anyone who hasn't
// agreed, has unsubscribed, bounced or complained, and nobody ever goes through a series twice.

type StepContent = Pick<AutomationStep, "subject" | "preview_text" | "body" | "button_label" | "button_url" | "product_id" | "discount_code" | "file_product_id">;
/** What the emails of one workspace can use: live products, files to give away, codes that work. */
export type Ingredients = {
  products: Map<string, ShowcaseProduct>; files: Map<string, string>;
  codes: Map<string, { usable: boolean; label: string; scope?: string }>;
};

/** Only what these emails mention is looked up, so a plain email costs nothing. */
export async function ingredients(storeId: string, steps: Pick<StepContent, "product_id" | "discount_code" | "file_product_id">[]): Promise<Ingredients> {
  const chosen = (key: "product_id" | "file_product_id") => [...new Set(steps.flatMap((s) => s[key] ?? []))];
  const products = chosen("product_id"), files = chosen("file_product_id");
  const [live, digital, codes] = await Promise.all([
    products.length ? showcaseProducts(products, storeId) : [],
    files.length ? getSupabase().from("products").select("*").eq("store_id", storeId).eq("kind", "digital").in("id", files).not("storage_path", "is", null).is("deleted_at", null) : { data: [], error: null },
    steps.some((s) => s.discount_code) ? listDiscountCodes(storeId) : [],
  ]);
  if (digital.error) throw new HttpError(503, "Your products could not be loaded.");
  return {
    products: new Map(live.map((p) => [p.id, p])),
    files: new Map(((digital.data ?? []) as CatalogProduct[]).map((p) => [p.id, p.name])),
    codes: new Map(codes.map((c) => [c.code, { usable: c.usable, label: describeDiscount(c), scope: c.scope }])),
  };
}

/** Why an email can't go out as it is; null when it can. An email with a problem waits rather than going out broken. */
export function stepProblem(step: StepContent, has: Ingredients): string | null {
  if (step.discount_code) {
    const code = has.codes.get(step.discount_code);
    if (!code) return `The code ${step.discount_code} no longer exists.`;
    if (code.scope && code.scope !== "all") return `The code ${step.discount_code} only works in one storefront, and this email can go to people from others.`;
    if (!code.usable) return `The code ${step.discount_code} has expired or is switched off.`;
  }
  if ([step.body, step.subject, step.preview_text].some((part) => part?.includes("{code}"))) { if (!step.discount_code) return "It mentions {code}, but no discount code is chosen."; }
  if (step.product_id && !has.products.has(step.product_id)) return "The product it shows isn't published any more.";
  if (step.file_product_id && !has.files.has(step.file_product_id)) return "The file it sends is no longer available.";
  if (!step.button_label !== !step.button_url) return `The button needs ${step.button_label ? "a link" : "some text"}.`;
  if (/\[Write [^\]]*\]/.test(step.body)) return "It still has a [Write …] part for you to fill in.";
  return null;
}

/** One automation email in the shop's own look. `fileUrl` is the person's private link. */
export function buildAutomationEmail(step: StepContent, shop: ShopIdentity, has: Ingredients, { unsubscribe, postalAddress, fileUrl }: { unsubscribe: string; postalAddress: string; fileUrl: string | null }): Message {
  const code = step.discount_code, offer = code ? has.codes.get(code) : null;
  const fill = (text: string) => fillText(text, shop.name, code), subject = fill(step.subject);
  const blocks = parseBody(step.body), paragraphs = bodyText(blocks, fill);
  const picked = step.product_id ? has.products.get(step.product_id) : undefined;
  const linked = tagCampaignLinks({ subject, button_url: step.button_url }, picked ? [picked] : []);
  const product = linked.products[0], buttonUrl = linked.campaign.button_url;
  const file = step.file_product_id ? has.files.get(step.file_product_id) : null;
  const address = postalAddress.split("\n").join(", ");
  const why = `You're getting this because you signed up to hear from ${shop.name}.`;
  const html = shopEmail(shop, {
    title: subject, heading: subject, whole: true,
    preheader: step.preview_text ? fill(step.preview_text) : (paragraphs.find((p) => p.length > 12) ?? paragraphs[0] ?? "").replace(/\s+/g, " ").slice(0, 120),
    body: [
      bodyEmailHtml(blocks, fill),
      code ? `<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="margin:8px 0 20px"><tr><td align="center" bgcolor="#fafaf9" style="background-color:#fafaf9;border:1px dashed #a8a29e;border-radius:12px;padding:18px 16px;font-family:${EMAIL_SANS};text-align:center">${offer ? `<span style="display:block;font-size:14px;line-height:20px;color:#525252">${escapeHtml(offer.label)} with code</span>` : ""}<strong style="font-size:22px;line-height:30px;letter-spacing:1px;color:#171717">${escapeHtml(code)}</strong></td></tr></table>` : "",
      file && fileUrl ? `${emailButton("Download it now", fileUrl, { color: shop.accent })}<p style="margin:0 0 16px;font-size:14px;line-height:22px">${escapeHtml(file)}. This link works for ${TOKEN_LIFETIME_DAYS} days and up to ${MAX_DOWNLOADS} downloads.</p>` : "",
      product ? productCard(product, shop.accent) : "",
      step.button_label && buttonUrl ? emailButton(step.button_label, buttonUrl, { color: shop.accent }) : "",
    ].filter(Boolean).join("\n"),
    footer: `${escapeHtml(why)}<br><a style="color:#6b6b6b" href="${escapeHtml(unsubscribe)}">Unsubscribe</a><br><br>${escapeHtml(shop.name)}<br>${escapeHtml(address)}`,
  });
  const text = [
    ...paragraphs, code ? `${offer ? `${offer.label} with code ` : "Code: "}${code}` : "", file && fileUrl ? `Download ${file}: ${fileUrl}` : "",
    product ? productLine(product) : "", step.button_label && buttonUrl ? `${step.button_label}: ${buttonUrl}` : "",
    `${why} Unsubscribe: ${unsubscribe}\n${shop.name}, ${address}`,
  ].filter(Boolean).join("\n\n");
  return { subject, html, text };
}

export type StepView = StepDraft & { sent: number; problem: string | null };
export type AutomationView = { enabled: boolean; stopOnPurchase: boolean; steps: StepView[]; active: number; finished: number; updatedAt: string };

async function findAutomation(storeId: string, storefrontId: string | null): Promise<EmailAutomation | null> {
  const query = getSupabase().from("email_automations").select("*").eq("store_id", storeId).eq("trigger", "signup");
  const { data, error } = await (storefrontId ? query.eq("storefront_id", storefrontId) : query.is("storefront_id", null)).maybeSingle();
  if (error) throw new HttpError(503, "Your automations could not be loaded.");
  return data as EmailAutomation | null;
}
async function stepsOf(automationId: string): Promise<AutomationStep[]> {
  const { data, error } = await getSupabase().from("email_automation_steps").select("*").eq("automation_id", automationId).order("position");
  if (error) throw new HttpError(503, "Your automations could not be loaded.");
  return (data ?? []) as AutomationStep[];
}

/** A shop's welcome series for the admin page, or null when it has none yet. */
export async function automationView(storeId: string, storefrontId: string | null): Promise<AutomationView | null> {
  const automation = await findAutomation(storeId, storefrontId);
  if (!automation) return null;
  const db = getSupabase(), steps = await stepsOf(automation.id);
  const people = async (status: EmailEnrolment["status"]) =>
    (await db.from("email_enrolments").select("id", { count: "exact", head: true }).eq("automation_id", automation.id).eq("status", status)).count ?? 0;
  const [has, active, finished, sent] = await Promise.all([
    ingredients(storeId, steps), people("active"), people("finished"),
    Promise.all(steps.map(async (step) => (await db.from("email_sends").select("id", { count: "exact", head: true }).eq("step_id", step.id).neq("status", "failed")).count ?? 0)),
  ]);
  return {
    enabled: automation.enabled, stopOnPurchase: automation.stop_on_purchase, active, finished, updatedAt: automation.updated_at,
    steps: steps.map((s, i) => ({
      id: s.id, delayMinutes: s.delay_minutes, subject: s.subject, previewText: s.preview_text ?? "", body: s.body, buttonLabel: s.button_label ?? "", buttonUrl: s.button_url ?? "",
      productId: s.product_id ?? "", discountCode: s.discount_code ?? "", fileProductId: s.file_product_id ?? "", sent: sent[i], problem: stepProblem(s, has),
    })),
  };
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
    product_id: id(step.productId), discount_code: id(step.discountCode), file_product_id: id(step.fileProductId),
  };
}

export async function saveAutomation(body: Record<string, unknown>, storeId: string) {
  await requireApp(storeId, "email_automations");
  const storefrontId = await ownShop(body.shop, storeId);
  const raw = Array.isArray(body.steps) ? body.steps : [];
  if (raw.length > MAX_STEPS) throw new HttpError(400, `A series can have up to ${MAX_STEPS} emails.`);
  const steps = raw.map((step, i) => parseStep(step, `Email ${i + 1}`));
  if (new Set(steps.map((s) => s.id)).size !== steps.length) throw new HttpError(400, "Reload the page and try again.");
  let automation = await findAutomation(storeId, storefrontId);
  if (automation?.enabled) {
    if (!steps.length) throw new HttpError(409, "Switch the series off before removing its last email.");
    const has = await ingredients(storeId, steps);
    steps.forEach((step, i) => { const problem = stepProblem(step, has); if (problem) throw new HttpError(409, `Email ${i + 1}: ${problem}`); });
  }
  if (!automation) {
    const { error } = await getSupabase().from("email_automations").insert({ id: randomUUID(), store_id: storeId, storefront_id: storefrontId, trigger: "signup", enabled: false, stop_on_purchase: false });
    if (error && error.code !== "23505") throw new HttpError(503, "The series could not be saved.");
    automation = await findAutomation(storeId, storefrontId);
    if (!automation) throw new HttpError(503, "The series could not be saved.");
  }
  const { error } = await getSupabase().rpc("save_email_automation", { p_store_id: storeId, p_automation_id: automation.id, p_stop_on_purchase: body.stopOnPurchase === true, p_steps: steps });
  if (error) throw new HttpError(503, "The series could not be saved.");
  return { automation, steps };
}

/** What a draft that saves itself needs to hear back; the page already has the rest, such as the counts. */
export async function savedSummary({ automation, steps }: Awaited<ReturnType<typeof saveAutomation>>, storeId: string) {
  const [has, now] = await Promise.all([ingredients(storeId, steps), getSupabase().from("email_automations").select("enabled, updated_at").eq("id", automation.id).eq("store_id", storeId).maybeSingle()]);
  const row = now.data as Pick<EmailAutomation, "enabled" | "updated_at"> | null;
  if (now.error || !row) throw new HttpError(503, "Your automations could not be loaded.");
  return { enabled: row.enabled, updatedAt: row.updated_at, problems: Object.fromEntries(steps.map((s) => [s.id, stepProblem(s, has)])) };
}

export async function switchAutomation(body: Record<string, unknown>, storeId: string) {
  await requireApp(storeId, "email_automations");
  const storefrontId = await ownShop(body.shop, storeId);
  const automation = await findAutomation(storeId, storefrontId);
  if (!automation) throw new HttpError(409, "Save the series first.");
  if (body.enabled === true) {
    const [state, sender, steps] = await Promise.all([marketingState(), findSender(storeId, storefrontId), stepsOf(automation.id)]);
    if (state.state !== "live") throw new HttpError(503, "Email sending is still being approved for PodStore. Your series is saved, and you can switch it on as soon as that's done.");
    const paused = sender?.status === "paused";
    if (!senderReady(sender)) throw new HttpError(409, paused ? "Sending is paused for this shop. Open Email senders to see why." : "This shop needs its own verified domain before it can send. Set it up under Email senders.");
    if (!steps.length) throw new HttpError(409, "Add at least one email first.");
    const has = await ingredients(storeId, steps);
    steps.forEach((step, i) => { const problem = stepProblem(step, has); if (problem) throw new HttpError(409, `Email ${i + 1}: ${problem}`); });
  }
  const { error } = await getSupabase().from("email_automations").update({ enabled: body.enabled === true, updated_at: new Date().toISOString() }).eq("id", automation.id).eq("store_id", storeId);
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
  const storefrontId = await ownShop(body.shop, storeId);
  const step = parseStep(body.step, "This email", true);
  const [shop, sender, has] = await Promise.all([shopOf(storeId, storefrontId), findSender(storeId, storefrontId), ingredients(storeId, [step])]);
  return buildAutomationEmail(step, shop, has, {
    unsubscribe: unsubscribeUrl("test", shop.id), postalAddress: sender?.postal_address ?? "Your postal address appears here",
    fileUrl: step.file_product_id ? shop.url ?? getEnv().APP_URL : null,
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
const STALE_DAYS = 14;
/** The email due next: the first one after the furthest this person has got, so reordering never repeats any. */
export function nextStep(steps: AutomationStep[], sentStepIds: Set<string>) {
  const furthest = Math.max(-1, ...steps.filter((s) => sentStepIds.has(s.id)).map((s) => s.position));
  return steps.find((s) => s.position > furthest && !sentStepIds.has(s.id)) ?? null;
}

/** Whether they have ordered from this shop since they joined the series. */
async function hasBought(automation: EmailAutomation, email: string, since: string) {
  const db = getSupabase();
  const { data, error } = await db.from("orders").select("product_id, cart_snapshot").eq("store_id", automation.store_id).ilike("email", email.replace(/[\\%_]/g, "\\$&")).gte("created_at", since).limit(50);
  if (error) throw new Error("Could not read orders");
  const orders = (data ?? []) as Pick<Order, "product_id" | "cart_snapshot">[];
  if (!orders.length) return false;
  const { data: products } = await db.from("products").select("id, storefront_id").eq("store_id", automation.store_id).in("id", orders.map((o) => o.product_id));
  const shopOf = new Map(((products ?? []) as { id: string; storefront_id: string | null }[]).map((p) => [p.id, p.storefront_id]));
  return orders.some((o) => (o.cart_snapshot?.storefrontId ?? shopOf.get(o.product_id) ?? null) === automation.storefront_id);
}

type Series = { automation: EmailAutomation; steps: AutomationStep[]; sender: EmailSender; shop: ShopIdentity; has: Ingredients; allowance: { left: number } };

async function loadSeries(automationId: string, allowances: Map<string, { left: number }>): Promise<Series | null> {
  const { data } = await getSupabase().from("email_automations").select("*").eq("id", automationId).maybeSingle();
  const automation = data as EmailAutomation | null;
  if (!automation?.enabled) return null;
  // A deleted shop never writes to anyone again.
  if (automation.storefront_id && !(await ownStorefront(automation.storefront_id, automation.store_id))) return null;
  const sender = await findSender(automation.store_id, automation.storefront_id);
  if (!senderReady(sender)) return null;
  const steps = await stepsOf(automation.id);
  const [shop, has] = await Promise.all([shopIdentity(automation.store_id, automation.storefront_id), ingredients(automation.store_id, steps)]);
  if (!allowances.has(sender.id)) allowances.set(sender.id, { left: await allowanceLeft(sender) });
  return { automation, steps, sender, shop, has, allowance: allowances.get(sender.id)! };
}

/** Handles one person whose turn may have come. Returns whether an email went out, and whether their shop must stop for now. */
async function advance(enrolment: EmailEnrolment, series: Series): Promise<"sent" | "none" | "stop"> {
  const db = getSupabase(), { automation, steps, sender, shop, has, allowance } = series;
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
  const { data: sends, error: sendsError } = await db.from("email_sends").select("step_id, created_at").eq("automation_id", automation.id).eq("subscriber_id", person.id).order("created_at", { ascending: false });
  if (sendsError) throw new Error("Could not read what was sent");
  const sent = (sends ?? []) as Pick<EmailSend, "step_id" | "created_at">[];
  const step = nextStep(steps, new Set(sent.flatMap((row) => (row.step_id ? [row.step_id] : []))));
  if (!step) { await settle({ status: "finished" }); return "none"; }
  const due = Date.parse(sent[0]?.created_at ?? enrolment.created_at) + step.delay_minutes * 60_000;
  if (due > Date.now()) { await settle({ next_send_at: new Date(due).toISOString() }); return "none"; }
  if (Date.now() - due > STALE_DAYS * 86_400_000) { await settle({ status: "finished" }); return "none"; }
  if (automation.stop_on_purchase && await hasBought(automation, person.email, enrolment.created_at)) { await settle({ status: "stopped", stop_reason: "purchased" }); return "none"; }
  if (stepProblem(step, has)) { await wait(6 * 3_600_000); return "none"; }
  if (allowance.left <= 0) { await wait(3_600_000); return "none"; }

  allowance.left--;
  const token = step.file_product_id ? issueToken() : null;
  const fileUrl = token ? new URL("/api/email-file", getEnv().APP_URL) : null;
  fileUrl?.searchParams.set("token", token!.token);
  fileUrl?.searchParams.set("shop", shop.id);
  const message = buildAutomationEmail(step, shop, has, { unsubscribe: unsubscribeUrl(person.unsubscribe_token, shop.id), postalAddress: sender.postal_address, fileUrl: fileUrl?.toString() ?? null });
  const result = await deliver(sender, person, message, { automation_id: automation.id, step_id: step.id },
    token ? { file_product_id: step.file_product_id, file_token_hash: token.hash, file_expires_at: token.expiresAt } : undefined);
  if (result === "later" || result === "stop") { allowance.left++; await wait(result === "later" ? 5 * 60_000 : 3_600_000); return result === "stop" ? "stop" : "none"; }
  const after = nextStep(steps, new Set([...sent.flatMap((row) => (row.step_id ? [row.step_id] : [])), step.id]));
  if (after) await wait(after.delay_minutes * 60_000); else await settle({ status: "finished" });
  return result === "sent" ? "sent" : "none";
}

/** Sends every automation email that has come due. Runs every few minutes; safe to run twice at once. */
export async function runEmailAutomations(budgetMs = 40_000) {
  const state = await marketingState();
  if (state.state !== "live") return { state: state.state, sent: 0 };
  const deadline = Date.now() + budgetMs;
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
