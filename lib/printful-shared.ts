// Printful print-on-demand: types and pure helpers shared by the builder (browser) and the server
// (lib/printful.ts). Positions are in inches, as Printful's API takes them.

export const PRINTFUL_SKU_PREFIX = "printful:";
export const MAX_PRINTFUL_VARIANTS = 50;
/** Mockups are slow and rate-limited by Printful: one per colour, a handful at a time. */
export const MAX_MOCKUP_COLORS = 6;

/** A variant's supplier SKU for a Printful catalogue variant, and back. */
export const printfulSku = (catalogVariantId: number) => `${PRINTFUL_SKU_PREFIX}${catalogVariantId}`;
export function printfulVariantId(sku: string | null | undefined): number | null {
  if (!sku?.startsWith(PRINTFUL_SKU_PREFIX)) return null;
  const id = Number(sku.slice(PRINTFUL_SKU_PREFIX.length));
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export type CatalogProductSummary = {
  id: number; name: string; brand: string | null; model: string | null; image: string | null;
  variantCount: number; categoryId: number | null; techniques: { key: string; name: string; isDefault: boolean }[];
};
export type CatalogCategory = { id: number; parentId: number | null; title: string };
export type CatalogVariant = { id: number; name: string; size: string | null; color: string | null; colorCode: string | null; image: string | null };
/** Where artwork can print on a product (a mockup style's print area), in inches. */
export type PrintArea = { placement: string; name: string; technique: string; width: number; height: number; dpi: number | null };
export type CatalogProductDetail = {
  product: CatalogProductSummary & { description: string };
  variants: CatalogVariant[];
  /** Printful's price for each variant with one print, by technique: cents in `currency`. */
  prices: Record<number, Record<string, number>>;
  /** Extra charge per additional placement, by placement key, in cents. */
  placementPrices: Record<string, number>;
  currency: string;
  areas: PrintArea[];
};
/** What Printful charges to deliver one item, as it quoted it. Days are null when Printful gives no estimate. */
export type PrintfulShippingQuote = { amount: number; minDays: number | null; maxDays: number | null; customs: boolean };
export type PrintfulShippingQuotes = {
  /** By catalogue variant; null when Printful has no delivery for it. */
  quotes: Record<number, PrintfulShippingQuote | null>;
  /** Who pays it: the buyer, the store (free delivery), the store's own US rate instead, or nobody yet (country off). */
  paidBy: "buyer" | "store" | "own-rate" | "off";
};
export type Position = { width: number; height: number; top: number; left: number };
export type DesignPlacement = { placement: string; url: string; position: Position };
export type Mockup = { variantId: number; placement: string; url: string };

/** Sizes Printful sells in the chosen colours that weren't chosen, so a product isn't saved short of sizes by accident. */
export function sizesLeftOut(detail: Pick<CatalogProductDetail, "variants" | "prices">, technique: string, chosenIds: number[]): CatalogVariant[] {
  const chosen = new Set(chosenIds);
  const colors = new Set(detail.variants.filter((v) => chosen.has(v.id)).map((v) => v.color));
  return detail.variants.filter((v) => v.size && colors.has(v.color) && !chosen.has(v.id) && detail.prices[v.id]?.[technique] !== undefined);
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Where artwork sits in a print area: `scale` is its share of the area's width (0.1 to 1), `offset` how far
 * down the free space it sits (0 top, 0.5 middle, 1 bottom), `aspect` its height over width. Always centred
 * across, and shrunk to fit when it would run off the bottom.
 */
export function positionFor(area: Pick<PrintArea, "width" | "height">, scale: number, offset: number, aspect: number): Position {
  const s = Math.min(1, Math.max(0.1, Number.isFinite(scale) ? scale : 1));
  const o = Math.min(1, Math.max(0, Number.isFinite(offset) ? offset : 0));
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  let width = area.width * s, height = width * a;
  if (height > area.height) { height = area.height; width = height / a; }
  return { width: round(width), height: round(height), left: round((area.width - width) / 2), top: round((area.height - height) * o) };
}

/** The artwork's print resolution at that size: under 150 dpi prints blurry. */
export function printDpi(pixelWidth: number, position: Position) {
  return position.width > 0 ? Math.round(pixelWidth / position.width) : 0;
}

/** How artwork at that resolution prints: under 150 dpi looks blurry, 300 and up is as sharp as it gets. */
export const printQuality = (dpi: number): "low" | "good" | "excellent" => dpi < 150 ? "low" : dpi < 300 ? "good" : "excellent";

export const MAX_ARTWORK_BYTES = 25 * 1024 * 1024;
/** Why a file can't be print artwork, or null when it can. */
export function artworkProblem(file: { type: string; size: number }): string | null {
  if (file.type !== "image/png" && file.type !== "image/jpeg") return "That file type can't be printed. Choose a PNG or JPG.";
  if (file.size === 0) return "This file is empty. Choose a different one.";
  if (file.size > MAX_ARTWORK_BYTES) return `This file is ${fileSizeLabel(file.size)}. Print files can be up to 25 MB.`;
  return null;
}
export const fileSizeLabel = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/** Profit share of the selling price, in whole percent; null when there's no price. */
export function marginPercent(price: number, cost: number) {
  return price > 0 ? Math.round(((price - cost) / price) * 100) : null;
}

/** A price that leaves `margin` (0 to 0.9) after cost, rounded up to end in .99 (cents). */
export function suggestedPrice(cost: number, margin = 0.4) {
  const raw = cost / (1 - Math.min(0.9, Math.max(0, margin)));
  return Math.max(99, Math.ceil(raw / 100) * 100 - 1);
}

/** What each Printful order status means to the owner. */
export const PRINTFUL_STATUS_LABELS: Record<string, string> = {
  queued: "Sending to Printful",
  draft: "Waiting for your approval",
  error: "Couldn't send",
  inreview: "Printful is reviewing it",
  pending: "Sent, waiting to be printed",
  failed: "Printful couldn't take it",
  canceled: "Cancelled at Printful",
  inprocess: "Being printed",
  onhold: "On hold at Printful",
  partial: "Partly shipped",
  fulfilled: "Shipped",
};
