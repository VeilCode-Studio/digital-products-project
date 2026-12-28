import type { DnsRecord } from "./domain-types";

// Email Automations: types, limits, starter emails and wording shared by the server and the admin pages.

/** The value a shop select uses for the workspace's own shop (products outside any storefront). */
export const OWN_SHOP = "standalone";
export const MAX_STEPS = 10;
export const MAX_DELAY_MINUTES = 90 * 1440;
export const SUBJECT_LIMIT = 150;
export const PREVIEW_LIMIT = 150;
export const BODY_LIMIT = 10_000;

export type SenderStatus = "pending" | "verified" | "paused";
export type PauseReason = "domain_removed" | "verification_failed" | "reputation";
/** `website` marks a shop's own address, added first when only a catch-all record keeps that shop online. */
export type SenderRecord = DnsRecord & { priority?: number; website?: true };
export type EmailSender = {
  id: string; store_id: string; storefront_id: string | null; domain_id: string | null; domain: string;
  from_name: string; from_local: string; reply_to: string; postal_address: string;
  status: SenderStatus; pause_reason: PauseReason | null; records: SenderRecord[]; auto_dns: boolean; tenant: string;
  checked_at: string | null; verified_at: string | null; paused_at: string | null; created_at: string; updated_at: string;
  /** Another domain being set up for this sender. Emails keep leaving from the old one until it is verified. */
  moving?: SenderMove | null;
};
export type SenderMove = { domain_id: string; domain: string; records: SenderRecord[]; auto_dns: boolean };
/** Where a shop stands on the Email senders page. */
export type SenderStage = "domain" | "setup" | "verify" | "paused" | "ready";
export const senderStage = (sender: Pick<EmailSender, "status"> | null, hasDomain: boolean): SenderStage =>
  !sender ? (hasDomain ? "setup" : "domain") : sender.status === "verified" ? "ready" : sender.status === "paused" ? "paused" : "verify";
export type EmailAutomation = {
  id: string; store_id: string; storefront_id: string | null; trigger: "signup"; enabled: boolean; stop_on_purchase: boolean;
  created_at: string; updated_at: string;
};
export type AutomationStep = {
  id: string; store_id: string; automation_id: string; position: number; delay_minutes: number; subject: string; preview_text: string | null; body: string;
  button_label: string | null; button_url: string | null; product_id: string | null; discount_code: string | null; file_product_id: string | null;
  created_at: string; updated_at: string;
};
export type EmailEnrolment = {
  id: string; store_id: string; automation_id: string; subscriber_id: string; status: "active" | "finished" | "stopped";
  stop_reason: "unsubscribed" | "purchased" | "bounced" | "complained" | null; next_send_at: string; claimed_until: string | null; created_at: string;
};
export type EmailSend = {
  id: string; store_id: string; sender_id: string | null; subscriber_id: string | null; automation_id: string | null; step_id: string | null; campaign_id: string | null;
  status: "sending" | "sent" | "failed" | "bounced" | "complained"; message_id: string | null;
  file_product_id: string | null; file_token_hash: string | null; file_downloads: number; file_expires_at: string | null; created_at: string;
};

/** One email as the editor holds it. */
export type StepDraft = {
  id: string; delayMinutes: number; subject: string; previewText: string; body: string; buttonLabel: string; buttonUrl: string;
  productId: string; discountCode: string; fileProductId: string;
};
export type DelayUnit = "minutes" | "hours" | "days";
const UNIT: Record<DelayUnit, number> = { minutes: 1, hours: 60, days: 1440 };
export function splitDelay(minutes: number): { value: number; unit: DelayUnit } {
  if (minutes && minutes % 1440 === 0) return { value: minutes / 1440, unit: "days" };
  if (minutes && minutes % 60 === 0) return { value: minutes / 60, unit: "hours" };
  return { value: minutes, unit: "minutes" };
}
export const joinDelay = (value: number, unit: DelayUnit) => Math.min(MAX_DELAY_MINUTES, Math.max(0, Math.round(value * UNIT[unit])));
/** "Right after signing up", "2 days after the previous email". */
export function describeDelay(minutes: number, first: boolean) {
  if (!minutes) return first ? "Right after they confirm" : "Straight after the previous email";
  const { value, unit } = splitDelay(minutes);
  return `${value} ${value === 1 ? unit.slice(0, -1) : unit} after ${first ? "they confirm" : "the previous email"}`;
}

/** "Immediately · Day 0" as the sequence shows it: the wait, and the day it falls on counted from signing up. */
export function describeWait(minutes: number, before: number) {
  const { value, unit } = splitDelay(minutes), day = Math.floor((before + minutes) / 1440);
  return { wait: minutes ? `Wait ${value} ${value === 1 ? unit.slice(0, -1) : unit}` : "Immediately", day };
}

/** {shop} and {code} in a subject or body become the shop's name and the email's discount code. */
export const fillText = (text: string, shop: string, code: string | null) => text.replaceAll("{shop}", shop).replaceAll("{code}", code ?? "");

type Template = { key: string; name: string; hint: string; subject: string; body: string; needs?: "code" | "file" | "product" };
export const STEP_TEMPLATES: Template[] = [
  { key: "welcome", name: "Welcome", hint: "Say hello and what to expect", subject: "Welcome to {shop}",
    body: "Hi,\n\nThanks for joining us. You're on the list, so you'll hear about new products and offers from {shop} first.\n\nIf you have a question, just reply to this email. We read every one." },
  { key: "file", name: "Free download", hint: "Send a guide through a private link", subject: "Your download from {shop}", needs: "file",
    body: "Hi,\n\nHere's the download we promised. Use the button below to save your copy." },
  { key: "discount", name: "Discount code", hint: "A reason to place a first order", subject: "A little something from {shop}", needs: "code",
    body: "Hi,\n\nThank you for signing up. Here's a code for your next order. Enter it at checkout." },
  { key: "product", name: "Product spotlight", hint: "Show one product with its photo and price", subject: "Something we think you'll like", needs: "product",
    body: "Hi,\n\nIf you're not sure where to start, have a look at this one." },
  { key: "story", name: "Your story", hint: "Why you started, in your own words", subject: "Why we started {shop}",
    body: "Hi,\n\nWe wanted to tell you a little about who's behind {shop}.\n\n[Write two or three sentences here: why you started, and what you care about.]" },
  { key: "reminder", name: "Code reminder", hint: "A nudge for people who haven't used it", subject: "Your code is still waiting", needs: "code",
    body: "Hi,\n\nJust a reminder that you still have a code to use at {shop}." },
];
export const templateStep = (key: string, id: string, delayMinutes: number): StepDraft => {
  const t = STEP_TEMPLATES.find((item) => item.key === key) ?? STEP_TEMPLATES[0];
  return { id, delayMinutes, subject: t.subject, previewText: "", body: t.body, buttonLabel: "", buttonUrl: "", productId: "", discountCode: "", fileProductId: "" };
};
/** The series a shop starts with; nothing is sent until the owner has read it and switched it on. */
export const STARTER_SERIES: [string, number][] = [["welcome", 0], ["story", 2 * 1440], ["product", 3 * 1440]];

/**
 * How many marketing emails a new sender may send a day. Inboxes distrust a new address that suddenly sends
 * thousands, so the limit grows with its age, as long as it isn't paused.
 */
export function dailyLimit(verifiedAt: string | null, now = Date.now()) {
  const days = verifiedAt ? (now - Date.parse(verifiedAt)) / 86_400_000 : 0;
  return days < 2 ? 100 : days < 7 ? 500 : days < 14 ? 2_000 : 5_000;
}

export const PAUSE_TEXT: Record<PauseReason, string> = {
  domain_removed: "The website domain this address was built on is no longer connected to this shop. Choose a connected domain to start sending again.",
  verification_failed: "The email records for this domain can't be found any more. Add them again below, then press Check now.",
  reputation: "Too many emails bounced or were marked as spam, so we paused sending to protect your domain. Contact PodStore support to have it reviewed.",
};
