import type { DnsRecord } from "./domain-types";
import type { ReviewRef } from "./review-refs";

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
/** The four series a shop can run, by what starts them. */
export const SERIES_KEYS = ["signup", "checkout", "purchase", "win_back"] as const;
export type SeriesKey = (typeof SERIES_KEYS)[number];
export const isSeries = (value: unknown): value is SeriesKey => (SERIES_KEYS as readonly unknown[]).includes(value);
export type EmailAutomation = {
  id: string; store_id: string; storefront_id: string | null; trigger: SeriesKey; enabled: boolean; stop_on_purchase: boolean;
  /** When it was last switched on. Orders placed before that never start a series. */
  enabled_at?: string | null;
  /** Win back only: this many days without an order. */
  quiet_days?: number | null;
  created_at: string; updated_at: string;
};
export type AutomationStep = {
  id: string; store_id: string; automation_id: string; position: number; delay_minutes: number; subject: string; preview_text: string | null; body: string;
  button_label: string | null; button_url: string | null; product_id: string | null; discount_code: string | null; file_product_id: string | null;
  /** A buyer's published review shown in it (lib/review-refs.ts). */
  review?: ReviewRef | null;
  created_at: string; updated_at: string;
};
export type EmailEnrolment = {
  id: string; store_id: string; automation_id: string; subscriber_id: string; status: "active" | "finished" | "stopped";
  stop_reason: "unsubscribed" | "purchased" | "bounced" | "complained" | "cancelled" | "reminder" | null; next_send_at: string; claimed_until: string | null; created_at: string;
  /** What started it: the bag's checkout, the order, the last order before a quiet spell, or "once" for a sign-up. */
  occurrence?: string;
};
export type EmailSend = {
  id: string; store_id: string; sender_id: string | null; subscriber_id: string | null; automation_id: string | null; step_id: string | null; campaign_id: string | null;
  status: "sending" | "sent" | "failed" | "bounced" | "complained"; message_id: string | null;
  file_product_id: string | null; file_token_hash: string | null; file_downloads: number; file_expires_at: string | null; created_at: string;
  enrolment_id?: string | null;
  /** The shop it was from: its storefront, or the workspace for products outside one. */
  shop_id?: string | null;
  clicked_at?: string | null; unsubscribed_at?: string | null;
};

/** One email as the editor holds it. */
export type StepDraft = {
  id: string; delayMinutes: number; subject: string; previewText: string; body: string; buttonLabel: string; buttonUrl: string;
  productId: string; discountCode: string; fileProductId: string; review?: ReviewRef | null;
};
export type DelayUnit = "minutes" | "hours" | "days";
const UNIT: Record<DelayUnit, number> = { minutes: 1, hours: 60, days: 1440 };
export function splitDelay(minutes: number): { value: number; unit: DelayUnit } {
  if (minutes && minutes % 1440 === 0) return { value: minutes / 1440, unit: "days" };
  if (minutes && minutes % 60 === 0) return { value: minutes / 60, unit: "hours" };
  return { value: minutes, unit: "minutes" };
}
export const joinDelay = (value: number, unit: DelayUnit) => Math.min(MAX_DELAY_MINUTES, Math.max(0, Math.round(value * UNIT[unit])));
/** "Right after they confirm", "2 days after the previous email". */
export function describeDelay(minutes: number, first: boolean, series: SeriesKey = "signup") {
  const start = SERIES[series].from;
  if (!minutes) return first ? `Right after ${start}` : "Straight after the previous email";
  const { value, unit } = splitDelay(minutes);
  return `${value} ${value === 1 ? unit.slice(0, -1) : unit} after ${first ? start : "the previous email"}`;
}

/** "Immediately · Day 0" as the sequence shows it: the wait, and the day it falls on counted from what started it. */
export function describeWait(minutes: number, before: number) {
  const { value, unit } = splitDelay(minutes), day = Math.floor((before + minutes) / 1440);
  return { wait: minutes ? `Wait ${value} ${value === 1 ? unit.slice(0, -1) : unit}` : "Immediately", day };
}

/** The product setting that lets each email pick for the person it goes to (lib/email-automations.ts). */
export const AUTO_PRODUCT = "auto";
export const QUIET_DAYS = { usual: 60, min: 14, max: 730 };

/** What each series is, in the words the Automations page uses. */
export const SERIES: Record<SeriesKey, {
  name: string;
  /** Who it reaches, for the list. */
  who: string;
  /** The first card of the sequence: what starts it. */
  start: string;
  /** Ends "right after …" and "2 days after …". */
  from: string;
  /** Stops when they buy, whatever the merchant chose: the emails would make no sense after that. */
  alwaysStops: boolean;
  notes: string[];
  starter: [template: string, delayMinutes: number][];
}> = {
  signup: {
    name: "Welcome", who: "New subscribers, once they confirm their email.", start: "Subscriber confirms signup", from: "they confirm", alwaysStops: false,
    notes: ["Each person goes through it once, even if they sign up again."],
    starter: [["welcome", 0], ["story", 2 * 1440], ["product", 3 * 1440]],
  },
  checkout: {
    name: "Unfinished checkout", who: "Shoppers who ticked “Also email me about new products and offers” in the bag, then left without paying.", start: "Shopper leaves checkout without paying", from: "they leave", alwaysStops: true,
    notes: [
      "Each email lists what was in the bag, with a button that puts it all back.",
      "Someone who only asked for the bag reminder gets that one reminder and nothing from this series. Nobody gets both.",
      "Only the bag asks for an email before payment. Buy now and single-product pages don’t, so those shoppers can’t be reached.",
    ],
    starter: [["bag", 4 * 60], ["bag-again", 1440]],
  },
  purchase: {
    name: "After purchase", who: "Buyers who agreed to marketing emails: after a download is bought, or once a parcel arrives.", start: "Order is delivered or downloaded", from: "their order arrives", alwaysStops: false,
    notes: [
      "Buyers can agree in the bag: “Also email me about new products and offers” shows there while this is on.",
      "Order confirmations, tracking and the review request already go out on their own, so leave those out here.",
      "A parcel counts as arrived when it’s marked delivered, or 12 days after it ships.",
      "It ends if the order is cancelled or refunded, and starts at most once a month for each buyer.",
    ],
    starter: [["thanks", 1440], ["tips", 1440], ["related", 10 * 1440]],
  },
  win_back: {
    name: "Win back", who: "People who agreed to your emails and haven’t ordered for a while.", start: "No order for a while", from: "they go quiet", alwaysStops: true,
    notes: ["Buyers can agree in the bag: “Also email me about new products and offers” shows there while this is on.", "Each quiet spell starts it once. Someone who orders again can come back to it later."],
    starter: [["hello-again", 0], ["last-hello", 7 * 1440]],
  },
};

/** {shop} and {code} in a subject or body become the shop's name and the email's discount code. */
export const fillText = (text: string, shop: string, code: string | null) => text.replaceAll("{shop}", shop).replaceAll("{code}", code ?? "");

type Template = { key: string; name: string; hint: string; subject: string; body: string; needs?: "code" | "file" | "product"; /** Only offered in this series. */ only?: SeriesKey; auto?: true };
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
  { key: "bag", name: "You left something", hint: "Their bag, with a way back to it", subject: "You left something in your bag", only: "checkout",
    body: "Hi,\n\nYou didn't finish checking out at {shop}, so here's your bag in case you still want it." },
  { key: "bag-again", name: "Still deciding", hint: "An offer to answer questions", subject: "Still thinking it over?", only: "checkout",
    body: "Hi,\n\nIf something held you back, just reply to this email and ask. Your bag is still here when you're ready." },
  { key: "thanks", name: "Thank you", hint: "A short thank-you after it arrives", subject: "Thank you from {shop}", only: "purchase",
    body: "Hi,\n\nThank you for buying from {shop}. If anything isn't right, or you have a question, just reply to this email." },
  { key: "tips", name: "Care or usage tips", hint: "Help them get the most from it", subject: "Getting the most from your order", only: "purchase",
    body: "Hi,\n\nA few tips to help you get the most from your order.\n\n[Write two or three care or usage tips here, in your own words.]" },
  { key: "related", name: "Related products", hint: "Products that go with what they bought", subject: "More from {shop}", only: "purchase", needs: "product", auto: true,
    body: "Hi,\n\nSince you've ordered from us before, here's something else from {shop} you might like." },
  { key: "hello-again", name: "Hello again", hint: "Products they haven't bought yet", subject: "It's been a while", only: "win_back", needs: "product", auto: true,
    body: "Hi,\n\nIt's been a while, so here's a look at what's in the shop at {shop}." },
  { key: "last-hello", name: "Last hello", hint: "One last note, with a way out", subject: "Still want to hear from us?", only: "win_back",
    body: "Hi,\n\nWe don't want to fill your inbox. If you'd still like to hear from {shop}, there's nothing to do. If not, you can unsubscribe below at any time." },
];
export const templatesFor = (series: SeriesKey) => STEP_TEMPLATES.filter((t) => (t.only ? t.only === series : series === "signup" || t.key === "discount" || t.key === "product" || t.key === "story"));
export const templateStep = (key: string, id: string, delayMinutes: number): StepDraft => {
  const t = STEP_TEMPLATES.find((item) => item.key === key) ?? STEP_TEMPLATES[0];
  return { id, delayMinutes, subject: t.subject, previewText: "", body: t.body, buttonLabel: "", buttonUrl: "", productId: t.auto ? AUTO_PRODUCT : "", discountCode: "", fileProductId: "" };
};
/** The drafts a series starts with; nothing is sent until the owner has read them and switched it on. */
export function starterSteps(series: SeriesKey, shopUrl: string | null, newId: () => string = () => crypto.randomUUID()): StepDraft[] {
  return SERIES[series].starter.map(([key, delay]) => {
    const step = templateStep(key, newId(), delay);
    // The spotlight picks a product by itself, so the draft is ready as it stands.
    if (key === "product") step.productId = AUTO_PRODUCT;
    if (["product", "related", "hello-again", "last-hello"].includes(key) && shopUrl?.startsWith("https://")) { step.buttonLabel = "Visit the shop"; step.buttonUrl = shopUrl; }
    return step;
  });
}

/** An offer written into an email without the code that gives it: "20% off", "$5 off". */
export function offersIn(text: string) {
  return [...text.matchAll(/(\d{1,3}(?:\.\d+)?)\s?%\s*(?:off|discount)|[$£€]\s?\d+(?:\.\d{2})?\s*(?:off|discount)/gi)].map((m) => ({ text: m[0], percent: m[1] ? Number(m[1]) : null }));
}

/** What a series brought in. Orders placed within 7 days of clicking one of its emails. */
export type SeriesResults = { sent: number; clicked: number; orders: number; revenue: Record<string, number>; unsubscribed: number };
export const NO_RESULTS: SeriesResults = { sent: 0, clicked: 0, orders: 0, revenue: {}, unsubscribed: 0 };
export const CREDIT_DAYS = 7;
export function formatRevenue(revenue: Record<string, number>) {
  const parts = Object.entries(revenue).filter(([, amount]) => amount > 0);
  return (parts.length ? parts : [[Object.keys(revenue)[0] ?? "usd", 0] as [string, number]])
    .map(([currency, amount]) => new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(amount / 100)).join(" + ");
}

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
