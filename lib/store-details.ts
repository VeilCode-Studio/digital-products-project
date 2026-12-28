import { isUsRule, type UsRule } from "./shipping-countries";
import { POLICY_KINDS, type StorePolicies } from "./store-policies";

// A storefront's selling details (storefronts.selling_details): who sells, returns, processing time and who
// pays US delivery, entered once. Every product follows them except the ones it sets itself
// (products.own_details). The database copies them onto the products (supabase/migrations/20261229090000),
// so a product's policies are always complete by themselves; mergeDetails and differingDetails here are the
// same two rules for the server and the browser. Safe to import from the browser.

export const DETAIL_KEYS = ["sellerName", "sellerAddress", "governingLaw", "processingDays", "returnWindowDays", "returnShippingPaidBy", "refundDays", "lostParcelDays", "responseTime", "extra"] as const;
export type DetailKey = (typeof DETAIL_KEYS)[number];
/** What a product can set itself: any detail, or "shipping" for who pays US delivery. */
export type OwnKey = DetailKey | "shipping";

/** The parts of a product's editor that follow or leave the storefront together. */
export const DETAIL_GROUPS = [
  { id: "seller", label: "Who sells", keys: ["sellerName", "sellerAddress", "governingLaw"] },
  { id: "orders", label: "Orders and delivery", keys: ["processingDays", "lostParcelDays"] },
  { id: "returns", label: "Returns", keys: ["returnWindowDays", "returnShippingPaidBy", "refundDays"] },
  { id: "support", label: "Support", keys: ["responseTime"] },
  { id: "extra", label: "Your own paragraphs", keys: ["extra"] },
  { id: "shipping", label: "Who pays US delivery", keys: ["shipping"] },
] as const satisfies readonly { id: string; label: string; keys: readonly OwnKey[] }[];
export type DetailGroupId = (typeof DETAIL_GROUPS)[number]["id"];

export type StoreDetails = {
  /** Policy settings, without a version or date. Empty until the merchant fills them in. */
  policies: Partial<Omit<StorePolicies, "version" | "updatedAt">> & Record<string, unknown>;
  /** Who pays US delivery. Null follows the account's setting under Settings. */
  shipping: UsRule | null;
  /** The delivery option new products start with, for products the merchant ships themselves. */
  shippingProfileId: string | null;
};

const object = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});
/** Postgres keeps an object's keys in its own order, so compare by content. */
const canonical = (value: unknown): string => Array.isArray(value) ? `[${value.map(canonical).join()}]`
  : value && typeof value === "object" ? `{${Object.keys(value).sort().map((key) => `${key}:${canonical((value as Record<string, unknown>)[key])}`).join()}}` : JSON.stringify(value ?? null);
export const sameDetail = (a: unknown, b: unknown) => canonical(a) === canonical(b);

export const isOwnKey = (value: unknown): value is OwnKey => value === "shipping" || (DETAIL_KEYS as readonly unknown[]).includes(value);

/** Reads saved details; anything missing means the storefront hasn't set it. */
export function parseStoreDetails(value: unknown): StoreDetails {
  const raw = object(value), saved = object(raw.policies);
  return {
    policies: Object.fromEntries(DETAIL_KEYS.filter((key) => key in saved).map((key) => [key, saved[key]])),
    shipping: isUsRule(raw.shipping) ? raw.shipping : null,
    shippingProfileId: typeof raw.shippingProfileId === "string" ? raw.shippingProfileId : null,
  };
}

/** Whether every detail a published product needs is there. */
export function detailsComplete(policies: Record<string, unknown>) {
  const days = object(policies.processingDays), number = (value: unknown) => typeof value === "number";
  return !!policies.sellerName && !!policies.governingLaw && number(days.min) && number(days.max) && number(policies.returnWindowDays)
    && number(policies.refundDays) && number(policies.lostParcelDays) && (policies.returnShippingPaidBy === "customer" || policies.returnShippingPaidBy === "store");
}

/** The details these policies differ on. Unfinished policies hold form defaults, so only what was typed counts there. */
export function differingDetails(policies: Record<string, unknown> | null | undefined, details: StoreDetails["policies"]): DetailKey[] {
  const own = object(policies), finished = "version" in own;
  return DETAIL_KEYS.filter((key) => {
    if (!(key in details)) return false;
    if (finished) return !sameDetail(own[key] ?? (key === "extra" ? {} : ""), details[key]);
    return ["sellerName", "sellerAddress", "governingLaw", "extra"].includes(key)
      && own[key] !== undefined && own[key] !== null && own[key] !== "" && !sameDetail(own[key], {}) && !sameDetail(own[key], details[key]);
  });
}

/** Policies with the storefront's details filled in, except the product's own. Dated `today` when that changes them. */
export function mergeDetails(policies: Record<string, unknown> | null | undefined, details: StoreDetails["policies"], own: readonly string[], today: string): Record<string, unknown> {
  const { version, updatedAt, ...before } = object(policies);
  const merged: Record<string, unknown> = { ...before };
  for (const key of DETAIL_KEYS) if (key in details && !own.includes(key)) merged[key] = details[key];
  if (version !== undefined && sameDetail(merged, before)) return { ...before, version, updatedAt };
  return detailsComplete(merged) ? { ...merged, version: 1, updatedAt: today } : merged;
}

/** Promises a new product's page may start with: only the ones its settings make true. */
export function trueClaims(policies: Record<string, unknown> | null | undefined, shipping: UsRule | null | undefined) {
  const days = object(policies).returnWindowDays;
  return [
    ...(shipping === "free" ? ["Free US shipping"] : []),
    ...(typeof days === "number" && days > 0 ? [`${days}-day returns`] : []),
  ];
}

const FREE = /\bfree\s+(?:[a-z]+\s+){0,2}(?:shipping|delivery|postage)\b|\bships?\s+free\b/i;
const OVER = /\b(?:over|above|orders? of|reach)\b/i;
const DAYS = /\b(\d{1,3})[\s-]*(?:day|night)s?\b[^.!?\n]{0,30}\b(?:returns?|refunds?|trial|guarantee)\b|\b(?:returns?|refunds?)\b[^.!?\n]{0,30}?\b(\d{1,3})[\s-]*days?\b/gi;

/** Any promise about free delivery or returns, for leaving out of a new product's sample wording. */
export const makesPromise = (text: string) => FREE.test(text) || new RegExp(DAYS.source, "i").test(text) || /\bfree returns?\b/i.test(text);

/** Text a merchant wrote that promises something their settings don't. Buyers' reviews aren't the merchant's promise. */
export function brokenPromises(page: unknown, policies: Record<string, unknown> | null | undefined, shipping: UsRule | null | undefined): string[] {
  const window = object(policies).returnWindowDays, found = new Set<string>();
  const visit = (value: unknown, key = "") => {
    if (typeof value === "string") {
      const text = value.trim();
      if (!text || /^(?:path|poster|id|type|href|url)$/.test(key)) return;
      if ((shipping === "supplier" || shipping === "rates") && FREE.test(text) && !OVER.test(text)) found.add(text.slice(0, 120));
      if (typeof window === "number") for (const match of text.matchAll(DAYS)) if (Number(match[1] ?? match[2]) > window) found.add(text.slice(0, 120));
    } else if (Array.isArray(value)) value.forEach((item) => visit(item, key));
    else if (value && typeof value === "object") for (const [name, item] of Object.entries(value)) visit(item, name);
  };
  for (const section of (Array.isArray(object(page).sections) ? object(page).sections as unknown[] : [])) {
    const { type, enabled, data } = object(section);
    if (enabled !== false && type !== "reviews") visit(data);
  }
  return [...found];
}

/** Which of the policy pages carry the merchant's own paragraphs. */
export const extraPages = (extra: unknown) => POLICY_KINDS.filter((kind) => !!object(extra)[kind]);

/** The rule in force once the account's setting fills any gap. */
export const effectiveRuleOf = (rule: UsRule | null | undefined, accountRule: UsRule): UsRule => rule ?? accountRule;
