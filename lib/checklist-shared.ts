import type { AppKey } from "./apps";

// The one list of what a store still needs, from sign-up to first sale and after (worked out in lib/checklist.ts).
// Overview, the setup guide, the studio's "Ready to share" and assistants all read it, so they always agree.
// Safe to import from the browser.

export type StepGroup = "setup" | "sale" | "run";
export type StepId =
  | "details" | "product" | "payments" | "plan" | "publish"
  | "link" | "pin" | "email" | "popup" | "bag" | "google"
  | "orders" | "downloads" | "supplier-alerts" | "costs" | "cj-account" | "cj-sku" | "cj-wallet" | "cj-first-order"
  | "certificates" | "delivery-times" | "uk-vat";
export type ChecklistStep = {
  id: StepId;
  group: StepGroup;
  title: string;
  /** Where it stands, in one sentence. */
  detail: string;
  /** unknown: it couldn't be checked just now, so nothing is claimed about it. */
  status: "done" | "open" | "skipped" | "unknown";
  /** Stops orders or payments right now, so it comes before everything else. */
  blocking?: boolean;
  /** Can't be started until the store is published. */
  waiting?: boolean;
  problems?: string[];
  action?: { label: string; href: string };
  /** The app to install first. */
  install?: AppKey;
  /** What the merchant can say themselves: only they know (tick), or it isn't for them (skip). */
  manual?: "tick" | "skip";
};
export type StoreChecklist = {
  /** The storefront's or product's id; "new" before there is a store; "other" for orders of stores since removed. */
  id: string;
  kind: "storefront" | "single" | "page" | "new" | "other";
  name: string;
  /** Shoppers can buy something here. */
  live: boolean;
  /** At least one order. */
  sold: boolean;
  /** The product "Get your first sale" is about. */
  productId: string | null;
  href: string | null;
  steps: ChecklistStep[];
  done: number;
  total: number;
  next: ChecklistStep | null;
  /** Nothing is open. */
  clear: boolean;
};

export const KIND_LABELS: Record<StoreChecklist["kind"], string> = {
  storefront: "Storefront", single: "Single-product store", page: "Product page", new: "Not started", other: "Earlier orders",
};
export const GROUP_LABELS: Record<StepGroup, string> = { setup: "Set up", sale: "Get your first sale", run: "Keep it running" };

export const isOpen = (step: ChecklistStep) => step.status === "open" || step.status === "unknown";

export const LAUNCH_TITLES = { link: "Short link", pin: "Pinterest Pin", email: "Email to subscribers", popup: "Pop-up", bag: "Bag offer", google: "Google" } as const satisfies Partial<Record<StepId, string>>;

/** Counts the steps and picks what comes next: anything stopping orders or payments, then the first open step. */
export function summarise(steps: ChecklistStep[]): Pick<StoreChecklist, "steps" | "done" | "total" | "next" | "clear"> {
  const open = steps.filter(isOpen);
  return {
    steps, total: steps.length, done: steps.length - open.length, clear: open.length === 0,
    next: open.find((step) => step.blocking) ?? open.find((step) => step.status === "open" && !step.waiting) ?? open[0] ?? null,
  };
}

/** Stores with something stopping sales first, then live ones with something open, then drafts, then the finished ones. */
export function byUrgency(a: StoreChecklist, b: StoreChecklist) {
  const rank = (list: StoreChecklist) => (list.next?.blocking ? 0 : list.clear ? 3 : list.live ? 1 : 2);
  return rank(a) - rank(b);
}

/** Steps the merchant can tick or skip. Anything else is worked out from real data and can't be ticked. */
export const TICKABLE: readonly StepId[] = ["certificates", "delivery-times", "uk-vat"];
export const SKIPPABLE: readonly StepId[] = ["link", "pin", "email", "popup", "bag", "google", "cj-account"];

/** PodStore's own list, for the platform owner only (lib/platform-checklist.ts). */
export const PLATFORM_TICKS = ["vercel", "supabase"] as const;

/** Where the ticks of the old go-live page went: they were kept in one browser. */
export const OLD_TICKS_KEY = "veilcode:go-live-ticks";
export const OLD_TICKS: Record<string, { scope: "" | "platform"; item: string }> = {
  "business:certs": { scope: "", item: "certificates" },
  "business:policies": { scope: "", item: "delivery-times" },
  "business:uk": { scope: "", item: "uk-vat" },
  "business:vercel": { scope: "platform", item: "vercel" },
  "business:supabase": { scope: "platform", item: "supabase" },
};
