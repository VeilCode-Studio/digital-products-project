// A sale: one offer, one code and one end time behind a pop-up, a countdown, an announcement, an email and a
// short link. The shapes, and the words PodStore drafts for each part. Pure and client-safe; lib/sales.ts stores
// and serves them.
import { offerLabel, type Offer } from "./code-scope";

export const SALE_PARTS = ["popup", "countdown", "announcement", "email", "link"] as const;
export type SalePart = (typeof SALE_PARTS)[number];
export type SaleScope = "storefront" | "collection" | "products";

// supabase/migrations/20270102090000_sales.sql
export type Sale = Offer & {
  id: string; store_id: string; storefront_id: string; name: string;
  scope: SaleScope; collection_id: string | null; product_ids: string[];
  code: string; starts_at: string; ends_at: string; time_zone: string;
  status: "draft" | "on" | "stopped"; parts: SalePart[];
  announcement: string; countdown_label: string; email_first: boolean; link_id: string | null;
  created_by: "owner" | "assistant"; started_at: string | null; stopped_at: string | null; created_at: string; updated_at: string;
};
export type SaleState = "Draft" | "Scheduled" | "Running" | "Ended" | "Stopped";

type Dates = Pick<Sale, "status" | "starts_at" | "ends_at">;
export function saleState(sale: Dates, now = Date.now()): SaleState {
  if (sale.status === "draft") return "Draft";
  if (sale.status === "stopped") return "Stopped";
  if (Date.parse(sale.ends_at) <= now) return "Ended";
  return Date.parse(sale.starts_at) > now ? "Scheduled" : "Running";
}
export const saleRunning = (sale: Dates, now = Date.now()) => saleState(sale, now) === "Running";
/** Finished for good: it can be read but not changed. */
export const saleOver = (sale: Dates, now = Date.now()) => ["Ended", "Stopped"].includes(saleState(sale, now));

/** The words a sale's parts use. Each is drafted from the facts and can be rewritten by the owner. */
export type SaleTexts = {
  announcement: string; countdownLabel: string;
  popupHeading: string; popupBody: string; popupSuccess: string;
  emailSubject: string; emailBody: string;
};
export type SaleFacts = {
  /** "20% off" */
  offer: string;
  /** "everything", "the Kitchen collection", "the Oak Tray" or "selected products" */
  what: string;
  code: string; endsAt: string; timeZone: string; storeName: string; emailFirst: boolean;
};

const zoned = (iso: string, timeZone: string, options: Intl.DateTimeFormatOptions) => {
  try { return new Intl.DateTimeFormat("en-US", { ...options, timeZone }).format(new Date(iso)); }
  catch { return new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(new Date(iso)); }
};
/** "January 4", in the owner's time zone. */
export const saleDay = (iso: string, timeZone: string) => zoned(iso, timeZone, { month: "long", day: "numeric" });
/** "January 4 at 11:59 PM GMT+1", with its zone, since shoppers may be in another one. */
export const saleMoment = (iso: string, timeZone: string) =>
  `${saleDay(iso, timeZone)} at ${zoned(iso, timeZone, { hour: "numeric", minute: "2-digit", timeZoneName: "short" })}`.replace(/\u202f/g, " ");

export function whatIsOnSale(sale: Pick<Sale, "scope" | "collection_id" | "product_ids">, collections: { id: string; name: string }[], products: { id: string; name: string }[]) {
  if (sale.scope === "storefront") return "everything";
  if (sale.scope === "collection") {
    const name = collections.find((entry) => entry.id === sale.collection_id)?.name;
    return name ? `the ${name.replace(/\s+collection$/i, "")} collection` : "selected products";
  }
  const only = sale.product_ids.length === 1 ? products.find((entry) => entry.id === sale.product_ids[0])?.name : null;
  return only ? `the ${only.replace(/^the\s+/i, "")}` : "selected products";
}

export function draftTexts(f: SaleFacts): SaleTexts {
  const deal = `${f.offer} ${f.what}`, day = saleDay(f.endsAt, f.timeZone), end = saleMoment(f.endsAt, f.timeZone);
  return {
    announcement: f.emailFirst ? `${deal} until ${day}.` : `${deal} with code ${f.code} until ${day}.`,
    countdownLabel: `${f.offer} ends in`,
    popupHeading: deal,
    popupBody: f.emailFirst ? `Sign up and we'll show you the code. The offer ends ${end}.` : `Add code ${f.code} in your bag before you check out. The offer ends ${end}.`,
    popupSuccess: `Use this code in your bag before you check out. The offer ends ${end}.`,
    emailSubject: `${deal} at ${f.storeName} until ${day}`,
    emailBody: `Hello,\n\nWe're running a sale: ${deal} at ${f.storeName}.\n\nUse code ${f.code} in your bag before you check out. The offer ends ${end}.\n\nThank you for being on our list.\n\n${f.storeName}`,
  };
}

/**
 * Keeps the words in step when the offer, code or dates change. Words the owner never touched are drafted again;
 * in words they wrote, only the old offer, code and dates are swapped for the new ones.
 */
export function followTexts(previous: SaleFacts, next: SaleFacts, current: SaleTexts): SaleTexts {
  const before = draftTexts(previous), after = draftTexts(next);
  const swaps = ([
    [saleMoment(previous.endsAt, previous.timeZone), saleMoment(next.endsAt, next.timeZone)],
    [saleDay(previous.endsAt, previous.timeZone), saleDay(next.endsAt, next.timeZone)],
    [previous.offer, next.offer],
    [previous.code, next.code],
  ] as const).filter(([from, to]) => from && from !== to);
  const swap = (text: string) => {
    // Marked first, so a new value is never mistaken for an old one ("10% off" inside "110% off" is left alone too).
    const marked = swaps.reduce((value, [from], index) => value.replace(new RegExp(`(?<![\\p{L}\\p{N}])${from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "gu"), `\u0000${index}\u0000`), text);
    return marked.replace(/\u0000(\d)\u0000/g, (_, index) => swaps[Number(index)][1]);
  };
  return Object.fromEntries((Object.keys(before) as (keyof SaleTexts)[]).map((key) => [key, current[key] === before[key] ? after[key] : swap(current[key])])) as SaleTexts;
}

/** The small label on a sale's pop-up. Shoppers see it, so it never holds the sale's own private name. */
export const SALE_EYEBROW = "LIMITED TIME";
export const saleOffer = (sale: Offer) => offerLabel(sale);

/** A code to start from: "SAVE20", or "TAKE5" for an amount. */
export const suggestCode = (offer: Offer) => (offer.percent_off ? `SAVE${offer.percent_off}` : `TAKE${Math.round((offer.amount_off ?? 0) / 100) || 5}`);

/** What one product leaves during the sale, as the lowest of its options. */
export type SaleProfitRow = {
  productId: string; name: string; image: string | null; currency: string;
  /** The option that leaves the least, when there are several. */
  option: string | null; options: number;
  price: number; salePrice: number;
  /** Profit on one at the full price, and during the sale. Null when a cost isn't known. */
  before: number | null; after: number | null; margin: number | null;
  problem: "loss" | "cost" | "delivery" | null;
  /** Bought at its cheapest bundle price with the code on top, when that leaves less than one on its own. */
  bundle: { quantity: number; after: number } | null;
};
export type SaleProfit = { rows: SaleProfitRow[]; losses: number; unknown: number; lowest: number | null };

export type SaleResults = {
  /** Pop-up views and link clicks. */
  views: number; popupViews: number; linkClicks: number;
  signups: number;
  /** Paid orders that used the code or came through the sale's link, each counted once. */
  orders: number; revenue: number; discounted: number; currency: string | null;
  emailsSent: number;
};

/** What a storefront needs to show a running sale. */
export type LiveSale = { announcement: string | null; countdown: string | null; endsAt: string };
