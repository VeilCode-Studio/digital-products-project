import "server-only";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { STORE_ID } from "./store-config";
import { deliveryTerms } from "./delivery-terms";
import { findCjVariant } from "./cj-options";
import { printfulVariantId } from "./printful-shared";
import { deliveryCharged, unitMargin, type DeliveryTerms } from "./unit-margin";
import { cjConfigured, cjPidFromUrl, cjVariantPrices, type CjVariantPrice } from "./cj";
import { variantLabel, storefrontMediaBase } from "./storefront";
import { parseStorePage } from "./store-page";
import type { CatalogProduct, ProductVariant } from "./catalog.types";
import type { Order } from "./database.types";

// Margin watch for physical products, without any supplier API that costs money:
//  - each variant records what one unit costs and what the supplier charges to ship it (manual);
//  - when an order is marked as ordered, what the owner really paid becomes the variant's cost;
//  - CJ products are re-priced daily from CJ's free API; every other supplier (AliExpress and the
//    like) gets a "check due" reminder once a week, since their prices can't be read automatically.
// Margin here is after supplier cost, card fees and any supplier shipping the buyer doesn't cover, before ad
// spend. Who covers it comes from the workspace's own delivery settings (lib/delivery-terms.ts).

export const MARGIN_TARGET = 0.3;
/** A supplier price this much above the recorded cost raises an alert. */
export const PRICE_RISE = 0.05;
/** Suppliers without an API are due a manual check after this many days. */
export const CHECK_EVERY_DAYS = 7;
const DAY = 86400_000;

export type CostVariant = ProductVariant;
export { unitMargin };
export type Supplier = "cj" | "printful" | "aliexpress" | "alibaba" | "other" | null;
export type MarginRow = {
  variantId: string; productId: string; productName: string; productSlug: string; productImage: string | null; sku: string | null; live: boolean; label: string;
  /** The storefront it sells in; null for a single-product store. */
  storefrontId: string | null;
  price: number; currency: string; unitCost: number | null; supplierShipping: number | null; margin: number | null; profit: number | null;
  costSource: CostVariant["cost_source"] | null; costUpdatedAt: string | null;
  supplierUrl: string | null; supplier: Supplier; checkedAt: string | null; checkDue: boolean; alert: string | null;
  /** Who pays US delivery for one of these, so the margin can be worked out again while a cost is typed. */
  delivery: DeliveryTerms;
};

export function supplierOf(url: string | null): Supplier {
  if (!url) return null;
  try {
    const host = new URL(url).hostname;
    if (/(^|\.)cjdropshipping\.com$/.test(host)) return "cj";
    if (/(^|\.)aliexpress\.(com|us|ru)$|(^|\.)aliexpress\.[a-z.]+$/.test(host)) return "aliexpress";
    if (/(^|\.)(alibaba|1688)\.com$/.test(host)) return "alibaba";
    return "other";
  } catch { return "other"; }
}

export function checkDue(variant: Pick<CostVariant, "supplier_url" | "supplier_checked_at">, now = Date.now()) {
  const supplier = supplierOf(variant.supplier_url);
  if (!supplier || supplier === "cj") return false;
  return !variant.supplier_checked_at || now - Date.parse(variant.supplier_checked_at) >= CHECK_EVERY_DAYS * DAY;
}

/** The product’s first hero image, for the thumbnail in the list. */
function productImage(product: CatalogProduct): string | null {
  try {
    const hero = parseStorePage(product.page, product.store_id, product.id).sections.find((section) => section.type === "hero" && section.enabled);
    const image = hero?.type === "hero" ? hero.data.media.find((item) => item.kind === "image") : undefined;
    return image ? storefrontMediaBase() + image.path : null;
  } catch { return null; }
}

export async function listMarginRows(now = Date.now(), storeId = STORE_ID, options: { includeStorefronts?: boolean } = {}): Promise<MarginRow[]> {
  const db = getSupabase();
  const { data: products, error } = await db.from("products").select("*").eq("store_id", storeId).eq("kind", "physical").is("deleted_at", null).order("sort_order");
  if (error) throw new HttpError(503, "Margins are temporarily unavailable.");
  const list = ((products ?? []) as CatalogProduct[]).filter((product) =>
    options.includeStorefronts !== false || !product.storefront_id);
  if (!list.length) return [];
  const { data: variants, error: variantError } = await db.from("product_variants").select("*").eq("store_id", storeId).in("product_id", list.map((product) => product.id)).order("position");
  if (variantError) throw new HttpError(503, "Margins are temporarily unavailable.");
  const byProduct = new Map(list.map((product) => [product.id, product]));
  const images = new Map(list.map((product) => [product.id, productImage(product)]));
  const termsFor = await deliveryTerms(storeId, list);
  return ((variants ?? []) as CostVariant[]).filter((variant) => variant.active).flatMap((variant) => {
    const product = byProduct.get(variant.product_id);
    if (!product) return [];
    const delivery = termsFor(product.id, variant.price_amount);
    const { profit, margin } = unitMargin(variant.price_amount, variant.unit_cost, variant.supplier_shipping, deliveryCharged(delivery, variant.supplier_shipping));
    return [{
      variantId: variant.id, productId: product.id, productName: product.name, productSlug: product.slug, productImage: images.get(product.id) ?? null, sku: variant.sku ?? null, live: product.status === "published", storefrontId: product.storefront_id ?? null,
      label: variantLabel(variant.options ?? {}) || "Default", price: variant.price_amount, currency: product.currency,
      unitCost: variant.unit_cost ?? null, supplierShipping: variant.supplier_shipping ?? null, margin, profit,
      costSource: variant.cost_source ?? null, costUpdatedAt: variant.cost_updated_at ?? null,
      supplierUrl: variant.supplier_url, supplier: printfulVariantId(variant.supplier_sku) ? "printful" as const : supplierOf(variant.supplier_url), checkedAt: variant.supplier_checked_at ?? null,
      checkDue: checkDue(variant, now), alert: variant.supplier_alert ?? null, delivery,
    }];
  });
}

export type MarginSummary = { belowTarget: number; missingCost: number; checksDue: number; alerts: number };
export function summarize(rows: MarginRow[]): MarginSummary {
  return {
    belowTarget: rows.filter((row) => row.margin !== null && row.margin < MARGIN_TARGET).length,
    missingCost: rows.filter((row) => row.unitCost === null).length,
    checksDue: rows.filter((row) => row.checkDue).length,
    alerts: rows.filter((row) => row.alert).length,
  };
}

const money = (value: unknown, label: string) => {
  if (value === null || value === undefined || value === "") return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > 100_000) throw new HttpError(400, `${label} must be an amount from 0.`);
  return Math.round(amount * 100);
};

async function ownVariant(id: unknown, storeId: string) {
  if (typeof id !== "string") throw new HttpError(400, "Choose a variant.");
  const { data, error } = await getSupabase().from("product_variants").select("*").eq("store_id", storeId).eq("id", id).maybeSingle();
  if (error) throw new HttpError(503, "Margins are temporarily unavailable.");
  if (!data) throw new HttpError(404, "That variant no longer exists.");
  return data as CostVariant;
}

/** The owner types in what a unit costs and what the supplier charges to ship it. */
export async function saveVariantCost(body: Record<string, unknown>, storeId = STORE_ID) {
  const variant = await ownVariant(body.variantId, storeId);
  const now = new Date().toISOString();
  const changes = { unit_cost: money(body.unitCost, "Unit cost"), supplier_shipping: money(body.supplierShipping, "Supplier shipping"), cost_source: "manual" as const, cost_updated_at: now, supplier_checked_at: now, supplier_alert: null };
  const { error } = await getSupabase().from("product_variants").update(changes).eq("id", variant.id).eq("store_id", storeId);
  if (error) throw new HttpError(500, "Could not save the cost.");
  return { ok: true };
}

/** "I checked the supplier and the price is unchanged." */
export async function markChecked(body: Record<string, unknown>, storeId = STORE_ID) {
  const variant = await ownVariant(body.variantId, storeId);
  const { error } = await getSupabase().from("product_variants").update({ supplier_checked_at: new Date().toISOString(), supplier_alert: null }).eq("id", variant.id).eq("store_id", storeId);
  if (error) throw new HttpError(500, "Could not save the check.");
  return { ok: true };
}

/**
 * What the owner paid the supplier for an order becomes the variants' recorded cost: the real price is
 * the best signal there is. Orders with several variant lines split the cost by each line's share of
 * the order, so a mixed order still updates every variant it contains.
 */
export async function learnFromOrder(order: Order, supplierCost: number) {
  const items = order.physical_snapshot?.items ?? [];
  const units = items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = items.reduce((sum, item) => sum + item.unitAmount * item.quantity, 0);
  if (!items.length || !units || !subtotal) return;
  const db = getSupabase();
  const now = new Date().toISOString();
  const { data: products } = await db.from("products").select("*").eq("store_id", order.store_id).in("id", [...new Set(items.map((item) => item.productId))]);
  const termsFor = await deliveryTerms(order.store_id, (products ?? []) as CatalogProduct[]).catch(() => null);
  for (const item of items) {
    const share = (item.unitAmount * item.quantity) / subtotal;
    const perUnit = Math.round((supplierCost * share) / item.quantity);
    const { data } = await db.from("product_variants").select("*").eq("store_id", order.store_id).eq("id", item.variantId).maybeSingle();
    const variant = data as CostVariant | null;
    if (!variant) continue;
    // The supplier's shipping is part of what was paid, so the product cost is what's left after it.
    const unitCost = Math.max(0, perUnit - (variant.supplier_shipping ?? 0));
    const { margin } = unitMargin(variant.price_amount, unitCost, variant.supplier_shipping, termsFor ? deliveryCharged(termsFor(item.productId, variant.price_amount), variant.supplier_shipping) : 0);
    const rose = variant.unit_cost !== null && variant.unit_cost !== undefined && unitCost > variant.unit_cost * (1 + PRICE_RISE);
    const alert = rose ? `Last order cost ${(perUnit / 100).toFixed(2)} a unit, up from ${(((variant.unit_cost ?? 0) + (variant.supplier_shipping ?? 0)) / 100).toFixed(2)}.`
      : margin !== null && margin < MARGIN_TARGET ? `Margin is ${Math.round(margin * 100)}% at the last order's cost.` : null;
    await db.from("product_variants").update({ unit_cost: unitCost, cost_source: "order" as const, cost_updated_at: now, supplier_checked_at: now, supplier_alert: alert }).eq("id", variant.id).eq("store_id", order.store_id).eq("product_id", item.productId);
  }
}

/** CJ stock at or below this raises a "running low" alert. */
export const LOW_STOCK = 20;

/** Which CJ variant a store variant is: by CJ's variant id or SKU in the supplier SKU field, or the only one there is. */
export function matchCjVariant(prices: CjVariantPrice[], supplierSku: string | null) {
  return findCjVariant(prices, supplierSku);
}

/** Active variants in every workspace that link to a CJ product, longest unchecked first (a thousand at a time). */
export async function activeCjVariants(): Promise<CostVariant[]> {
  const { data, error } = await getSupabase().from("product_variants").select("*").eq("active", true)
    .or("supplier_url.ilike.%cjdropshipping.com%").order("supplier_checked_at", { ascending: true, nullsFirst: true }).limit(1000);
  if (error) throw new Error("Could not load variants");
  return ((data ?? []) as CostVariant[]).filter((variant) => cjPidFromUrl(variant.supplier_url));
}

/**
 * The daily CJ check, for every workspace: re-price CJ variants, flag any that got dearer, ran low or out, or disappeared.
 * The products checked longest ago go first, so every product gets its turn even past the daily limit.
 */
export async function checkCjPrices(limit = 25, budgetMs = 40_000, onlyPids?: string[]) {
  if (!cjConfigured()) return { checked: 0, alerts: 0, skipped: "CJ_API_KEY not set" };
  const started = Date.now();
  const db = getSupabase();
  const cjVariants = await activeCjVariants();
  const byPid = new Map<string, CostVariant[]>();
  for (const variant of cjVariants) {
    const pid = cjPidFromUrl(variant.supplier_url)!;
    byPid.set(pid, [...(byPid.get(pid) ?? []), variant]);
  }
  const lastChecked = (variants: CostVariant[]) => Math.min(...variants.map((variant) => variant.supplier_checked_at ? Date.parse(variant.supplier_checked_at) || 0 : 0));
  const queue = [...byPid].filter(([pid]) => !onlyPids || onlyPids.includes(pid)).sort((a, b) => lastChecked(a[1]) - lastChecked(b[1])).slice(0, limit);
  let checked = 0; let alerts = 0;
  const now = new Date().toISOString();
  for (const [pid, variants] of queue) {
    // CJ allows about one call a second; stop in time for the daily job's other tasks. The rest go first tomorrow.
    if (Date.now() - started > budgetMs) break;
    const prices = await cjVariantPrices(pid).catch(() => undefined);
    if (prices === undefined) continue;
    for (const variant of variants) {
      const notes: string[] = []; let seen: number | null = null;
      if (prices === null || !prices.length) notes.push("CJ no longer lists this product.");
      else {
        const match = matchCjVariant(prices, variant.supplier_sku);
        if (!match) notes.push("Can't tell which CJ variant this is. Choose it under CJ supplier details in the product editor.");
        else {
          seen = match.cost;
          if (variant.unit_cost !== null && variant.unit_cost !== undefined && seen > variant.unit_cost * (1 + PRICE_RISE)) {
            notes.push(`CJ now charges ${(seen / 100).toFixed(2)}, up from ${(variant.unit_cost / 100).toFixed(2)}.`);
          }
          if (match.stock === 0) notes.push("CJ is out of stock of this variant.");
          else if (typeof match.stock === "number" && match.stock <= LOW_STOCK) notes.push(`CJ has only ${match.stock} left.`);
        }
      }
      const alert = notes.length ? notes.join(" ") : null;
      const changes: Partial<CostVariant> = { supplier_checked_at: now, supplier_price_seen: seen, supplier_alert: alert };
      // A variant with no recorded cost yet starts from CJ's price.
      if ((variant.unit_cost === null || variant.unit_cost === undefined) && seen !== null) Object.assign(changes, { unit_cost: seen, cost_source: "cj" as const, cost_updated_at: now });
      await db.from("product_variants").update(changes).eq("id", variant.id);
      checked += 1; if (alert) alerts += 1;
    }
  }
  return { checked, alerts };
}
