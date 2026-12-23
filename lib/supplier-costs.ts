import "server-only";
import { cjConfigured, cjPidFromUrl, cjProductDetails, cjShippingQuotes } from "./cj";
import { findCjVariant, type CjProductDetails, type CjShippingQuote, type CjShippingQuotes, type CjVariant } from "./cj-options";
import type { ProductVariant } from "./catalog.types";
import { getCatalogProduct, getStore } from "./catalog";
import { freeShippingGoals } from "./delivery-terms";
import { HttpError } from "./http";
import { printfulShippingRate } from "./printful";
import { printfulVariantId } from "./printful-shared";
import { isShipCountry, parseShippingSettings, type ShipCountry } from "./shipping-countries";
import { getSupabase } from "./supabase";
import { whoPays } from "./unit-margin";

// Supplier details for any workspace's products: a CJ product's options, stock and live delivery prices, and
// saving what the supplier charges as each variant's cost. Everything shown is the supplier's own figure;
// what it won't answer stays unknown. These are catalogue lookups: nothing here orders or spends.
// Results are kept for a while and shared between workspaces, because CJ allows about one call a second.

const DETAILS_MS = 60 * 60_000, QUOTE_MS = 30 * 60_000, QUOTES_AT_ONCE = 4;
const details = new Map<string, { at: number; value: CjProductDetails }>();
const quotes = new Map<string, { at: number; value: CjShippingQuote | null }>();

const requireCj = () => { if (!cjConfigured()) throw new HttpError(503, "CJ lookups aren't available right now. You can still fill in the supplier details yourself."); };

/** `fresh` skips the saved copy, for the owner's Refresh button. */
export async function cjDetails(pid: string, fresh = false) {
  requireCj();
  const saved = details.get(pid);
  if (!fresh && saved && Date.now() - saved.at < DETAILS_MS) return saved.value;
  const value = await cjProductDetails(pid);
  if (details.size > 300) details.clear();
  details.set(pid, { at: Date.now(), value });
  return value;
}

export async function cjDetailsFromLink(url: unknown, fresh: unknown) {
  const pid = cjPidFromUrl(typeof url === "string" ? url.trim() : null);
  if (!pid) throw new HttpError(400, "That isn't a CJ product page. Open the product on cjdropshipping.com and copy its address.");
  return cjDetails(pid, fresh === true);
}

/** The cheapest delivery of one unit, as checkout prices it: from CJ's US warehouse when it holds it, else from China. */
async function quoteOne(pid: string, variant: CjVariant, country: ShipCountry): Promise<CjShippingQuote | null> {
  const key = `${pid}:${country}:${variant.parcel}`;
  const saved = quotes.get(key);
  if (saved && Date.now() - saved.at < QUOTE_MS) return saved.value;
  let value: CjShippingQuote | null = null;
  for (const from of country === "US" && (variant.usStock ?? 0) > 0 ? ["US", "CN"] as const : ["CN"] as const) {
    const [cheapest] = await cjShippingQuotes(from, null, [{ vid: variant.vid, quantity: 1 }], country);
    if (cheapest) { value = { amount: cheapest.cost, name: cheapest.name, minDays: cheapest.minDays, maxDays: cheapest.maxDays, from }; break; }
  }
  if (quotes.size > 2000) quotes.clear();
  quotes.set(key, { at: Date.now(), value });
  return value;
}

/** Delivery prices for a few of a product's options to one country, and who pays them in this workspace. */
export async function cjQuotes(storeId: string, rawPid: unknown, country: unknown, rawVids: unknown, productId?: unknown): Promise<CjShippingQuotes> {
  if (!isShipCountry(country)) throw new HttpError(400, "Choose a country.");
  const vids = Array.isArray(rawVids) ? [...new Set(rawVids.filter((vid): vid is string => typeof vid === "string"))] : [];
  if (typeof rawPid !== "string" || !vids.length || vids.length > QUOTES_AT_ONCE) throw new HttpError(400, "Choose the options to price.");
  const product = await cjDetails(rawPid);
  const wanted = vids.map((vid) => {
    const variant = product.variants.find((entry) => entry.vid === vid);
    if (!variant) throw new HttpError(404, "CJ no longer lists one of these options. Refresh the CJ details.");
    return variant;
  });
  // Together (lib/cj.ts still spaces the calls out), asking once for options packed alike.
  const parcels = new Map(wanted.map((variant) => [variant.parcel, variant]));
  const priced = new Map(await Promise.all([...parcels].map(async ([parcel, variant]) => [parcel, await quoteOne(product.pid, variant, country)] as const)));
  const result: CjShippingQuotes["quotes"] = Object.fromEntries(wanted.map((variant) => [variant.vid, priced.get(variant.parcel) ?? null]));
  const own = country === "US" && typeof productId === "string" ? await getCatalogProduct(productId, storeId) : null;
  const freeFrom = own ? (await freeShippingGoals(storeId, [own])).get(own.id) ?? null : null;
  return { quotes: result, freeFrom, paidBy: whoPays(parseShippingSettings((await getStore(storeId))?.shipping_settings), country) };
}

/**
 * Saves what the supplier charges now as the cost and US shipping of a product's variants. Unless `mode` is
 * "replace", only what was never recorded is filled in, so a cost the owner typed or really paid is left
 * alone; `changed` lists variants now matched to a different supplier option, whose old figures are wrong.
 */
export async function recordSupplierCosts(storeId: string, productId: unknown, mode: unknown, changed: unknown = [], budgetMs = 40_000) {
  const product = typeof productId === "string" ? await getCatalogProduct(productId, storeId) : null;
  if (!product || product.kind !== "physical") throw new HttpError(404, "That product doesn't exist.");
  const db = getSupabase(), started = Date.now(), rematched = new Set(Array.isArray(changed) ? changed.slice(0, 100) : []);
  const { data, error } = await db.from("product_variants").select("*").eq("store_id", storeId).eq("product_id", product.id).eq("active", true).order("position");
  if (error) throw new HttpError(503, "Costs are temporarily unavailable.");
  const printfulRates = new Map<number, number>();
  let updated = 0, unmatched = 0, remaining = 0;
  for (const variant of (data ?? []) as ProductVariant[]) {
    const onlyMissing = mode !== "replace" && !rematched.has(variant.id);
    const printed = printfulVariantId(variant.supplier_sku), pid = cjPidFromUrl(variant.supplier_url);
    const needsCost = !printed && (!onlyMissing || variant.unit_cost === null || variant.unit_cost === undefined);
    const needsShipping = !onlyMissing || variant.supplier_shipping === null || variant.supplier_shipping === undefined;
    if ((!printed && !pid) || (!needsCost && !needsShipping)) continue;
    if (Date.now() - started > budgetMs) { remaining += 1; continue; }
    const now = new Date().toISOString(), changes: Partial<ProductVariant> = {};
    if (printed) {
      if (!printfulRates.has(printed)) printfulRates.set(printed, (await printfulShippingRate(storeId, "US", [{ catalogVariantId: printed, quantity: 1 }])).amount);
      changes.supplier_shipping = printfulRates.get(printed)!;
    } else {
      const cj = await cjDetails(pid!, mode === "replace" && !updated && !unmatched);
      const match = findCjVariant(cj.variants, variant.supplier_sku);
      if (!match) { unmatched += 1; continue; }
      const quote = needsShipping ? await quoteOne(cj.pid, match, "US") : null;
      if (needsCost) Object.assign(changes, { unit_cost: match.cost, cost_source: "cj" as const, cost_updated_at: now });
      if (quote) changes.supplier_shipping = quote.amount;
      if (needsCost || quote) Object.assign(changes, { supplier_checked_at: now, supplier_price_seen: match.cost, ...(needsCost ? { supplier_alert: null } : {}) });
    }
    if (!Object.keys(changes).length) continue;
    const saved = await db.from("product_variants").update(changes).eq("id", variant.id).eq("store_id", storeId);
    if (saved.error) throw new HttpError(500, "Could not save the supplier's prices.");
    updated += 1;
  }
  return { updated, unmatched, remaining };
}
