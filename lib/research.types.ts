import type { ShopState } from "./shop-state";

// Shared by the research board's server code (lib/research.ts) and its admin screen. No server imports.

export const STAGES = ["saved", "researching", "sourcing", "testing", "live", "rejected"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABELS: Record<Stage, string> = {
  saved: "Saved", researching: "Researching", sourcing: "Sourcing", testing: "Testing", live: "Live", rejected: "Rejected",
};
export const STAGE_HINTS: Record<Stage, string> = {
  saved: "Caught your eye", researching: "Checking demand", sourcing: "Finding a supplier",
  testing: "Store and ads", live: "Selling", rejected: "Not this one",
};

/** One ad that suggests the product sells. `startedAt` is the date it started running (YYYY-MM-DD). */
export type ResearchAd = { id: string; url: string; page: string; startedAt: string | null; source: "meta" | "manual"; note: string };
/** Amounts in cents (USD). */
export type ResearchSupplier = {
  source: "cj" | "manual"; id: string | null; name: string; url: string | null;
  cost: number; shipping: number | null; shippingName: string | null; days: string | null;
};
export const RESEARCH_KINDS = ["physical", "digital"] as const;
export type ResearchKind = (typeof RESEARCH_KINDS)[number];
export type ResearchProduct = {
  id: string; kind: ResearchKind; title: string; stage: Stage; notes: string; image_url: string | null;
  ads: ResearchAd[]; supplier: ResearchSupplier | null; target_price: number | null;
  store_product_id: string | null; created_at: string; updated_at: string;
};
/** `store` is what was made from the idea: a physical store (/s/) or a digital product (/p/). */
export type ResearchCard = ResearchProduct & { store: { store_id?: string; slug: string; status: string; kind: "digital" | "physical";
  /** The storefront it belongs to, if any, and whether shoppers can open it (lib/shop-state.ts). */
  storefront_id?: string | null; storefront_name?: string | null; state?: ShopState } | null };

/** A Meta Ad Library result, already summarised for the board. */
export type MetaAd = {
  id: string; page: string; pageId: string; text: string; title: string; url: string;
  startedAt: string | null; daysRunning: number | null; reach: number | null;
  /** How many of this page's ads in the results share this ad's headline or text. */
  versions: number; platforms: string[];
  /** Ads with the same text share a key; `pages` is how many different pages run that text. */
  copyKey: string; pages: number;
};
/** Filters Meta applies to the search itself, so the results aren't just the newest 100 ads. */
export const META_MIN_DAYS = [0, 7, 30, 60] as const;
export const META_MEDIA = ["ALL", "VIDEO", "IMAGE"] as const;
export type MetaFilters = { minDays?: (typeof META_MIN_DAYS)[number]; media?: (typeof META_MEDIA)[number] };
/** Reads filters from a request, falling back to no filter for anything unexpected. */
export function metaFilters(raw: unknown): Required<MetaFilters> {
  const input = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  return {
    minDays: (META_MIN_DAYS as readonly unknown[]).includes(input.minDays) ? input.minDays as Required<MetaFilters>["minDays"] : 0,
    media: (META_MEDIA as readonly unknown[]).includes(input.media) ? input.media as Required<MetaFilters>["media"] : "ALL",
  };
}
export type MetaSearch =
  | { status: "ok"; ads: MetaAd[]; countries: string[] }
  | { status: "not_configured" | "not_approved" | "token_expired" | "error"; message: string };

/** `listed`: how many stores have listed it on CJ, a rough sign of demand. */
/** `stock`: units across CJ's warehouses; `deliveryDays`: CJ's delivery cycle; `usStock`: found with the US-warehouse filter. */
export type CjProduct = {
  id: string; name: string; image: string | null; cost: number | null; category: string | null; listed: number | null; url: string;
  stock?: number | null; deliveryDays?: number | null; usStock?: boolean;
};
/** `shipsFrom`: where the shipping quote starts (CJ's US warehouse when it holds the variant). Stock is null when CJ didn't say. */
export type CjDetail = ResearchSupplier & { image: string | null; variants: number; shipsFrom: "US" | "CN" | null; stock: number | null; usStock: number | null };

/** The notes a CJ product is saved with: demand, stock, and where it ships from. */
export function cjNotes(product: Pick<CjProduct, "listed">, detail: Pick<CjDetail, "stock" | "usStock" | "shipsFrom">) {
  const count = (value: number) => value.toLocaleString("en-US");
  return [
    product.listed ? `Listed by ${count(product.listed)} stores on CJ.` : "",
    detail.stock === 0 ? "CJ is out of stock." : detail.stock !== null ? `${count(detail.stock)} in stock at CJ${detail.usStock ? `, ${count(detail.usStock)} in its US warehouse` : ""}.` : "",
    detail.shipsFrom === "US" ? "Shipping quoted from CJ's US warehouse." : detail.shipsFrom === "CN" ? "Shipping quoted from China." : "",
  ].filter(Boolean).join(" ");
}

export function daysSince(date: string | null, now = Date.now()) {
  if (!date) return null;
  const started = Date.parse(date);
  return Number.isNaN(started) ? null : Math.max(0, Math.floor((now - started) / 86400_000));
}

/** Card fees on the sale price: Stripe's standard US rate. An estimate, labelled as one in the UI. */
export const cardFee = (price: number) => Math.round(price * 0.029) + 30;

/** What one sale leaves after the product, shipping and card fees. Null until there's a price and a cost.
 *  Digital products have no supplier: a sale costs only the card fee. */
export function unitEconomics(item: Pick<ResearchProduct, "target_price" | "supplier"> & { kind?: ResearchKind }) {
  if (item.target_price === null) return null;
  if (item.kind === "digital" && !item.supplier) {
    const fees = cardFee(item.target_price);
    const profit = item.target_price - fees;
    return { landed: 0, fees, profit, margin: item.target_price > 0 ? profit / item.target_price : 0, shippingKnown: true };
  }
  if (!item.supplier) return null;
  const landed = item.supplier.cost + (item.supplier.shipping ?? 0);
  const fees = cardFee(item.target_price);
  const profit = item.target_price - landed - fees;
  return { landed, fees, profit, margin: item.target_price > 0 ? profit / item.target_price : 0, shippingKnown: item.supplier.shipping !== null };
}

/** The longest-running ad: the strongest single sign that a product sells. */
export type IdeaSource = "pinterest" | "meta" | "cj" | "own";
export const IDEA_SOURCE_LABELS: Record<IdeaSource, string> = { pinterest: "Pinterest", meta: "Meta ads", cj: "CJ", own: "Your idea" };
/** Where an idea came from: a Pinterest trend saves its note, Meta and CJ leave their source on the ad and supplier. */
export function ideaSource(item: { notes: string | null; ads: { source: string }[]; supplier: { source: string } | null }): IdeaSource {
  if (item.notes?.startsWith("From Pinterest Trends")) return "pinterest";
  if (item.ads.some((ad) => ad.source === "meta")) return "meta";
  if (item.supplier?.source === "cj") return "cj";
  return "own";
}

export function longestRunning(ads: ResearchAd[], now = Date.now()) {
  return ads.reduce<number | null>((best, ad) => {
    const days = daysSince(ad.startedAt, now);
    return days !== null && (best === null || days > best) ? days : best;
  }, null);
}
