import "server-only";
import { createHash } from "node:crypto";
import { cjCacheKey, cjConfigured, cjPidFromUrl, cjProductDetails, cjShippingQuotes } from "./cj";
import { findCjVariant, type CjProductDetails, type CjShippingQuote, type CjShippingQuotes, type CjVariant } from "./cj-options";
import type { ProductVariant } from "./catalog.types";
import { getCatalogProduct, getStore } from "./catalog";
import { freeShippingGoals } from "./delivery-terms";
import { HttpError } from "./http";
import { printfulShippingRate } from "./printful";
import { printfulVariantId } from "./printful-shared";
import { isShipCountry, parseShippingSettings, settingsFor, type ShipCountry, type ShippingSettings, type UsRule } from "./shipping-countries";
import { getSupabase } from "./supabase";
import { withCjLookups } from "./cj-connections";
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
  const key = cjCacheKey(pid), saved = details.get(key);
  if (!fresh && saved && Date.now() - saved.at < DETAILS_MS) return saved.value;
  const value = await cjProductDetails(pid);
  if (details.size > 300) details.clear();
  details.set(key, { at: Date.now(), value });
  return value;
}

export async function cjDetailsFromLink(url: unknown, fresh: unknown) {
  const pid = cjPidFromUrl(typeof url === "string" ? url.trim() : null);
  if (!pid) throw new HttpError(400, "That isn't a CJ product page. Open the product on cjdropshipping.com and copy its address.");
  return cjDetails(pid, fresh === true);
}

/** The cheapest delivery of one unit, as checkout prices it: from CJ's US warehouse when it holds it, else from China. */
async function quoteOne(pid: string, variant: CjVariant, country: ShipCountry): Promise<CjShippingQuote | null> {
  const key = cjCacheKey(`${pid}:${country}:${variant.parcel}`);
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
  return { quotes: result, freeFrom, paidBy: whoPays(settingsFor(parseShippingSettings((await getStore(storeId))?.shipping_settings), own?.us_shipping), country) };
}

/** A new order each day, so when there's more than one run can do, every product still gets its turn. */
const dailyTurn = (id: string, day: string) => createHash("sha256").update(`${day}:${id}`).digest("hex");

/**
 * The daily refresh, for every workspace: what CJ and Printful charge now to ship each option of the published
 * products to the US. Margins and the Google and Pinterest feeds read it. Only shipping changes, never a unit
 * cost or a price. A figure the owner typed stays, unless their buyers pay the supplier's live price anyway;
 * and when a supplier doesn't answer, the last figure stays too.
 */
export async function refreshSupplierShipping(budgetMs = 240_000, now = new Date()) {
  const db = getSupabase(), started = Date.now(), day = now.toISOString().slice(0, 10), PAGE = 1000, AT_ONCE = 10;
  const late = () => Date.now() - started > budgetMs;
  const products: { id: string; store_id: string; us_shipping?: UsRule | null }[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from("products").select("id,store_id,us_shipping").eq("kind", "physical").eq("status", "published").is("deleted_at", null).order("id").range(from, from + PAGE - 1);
    if (error) throw new Error("Could not load products");
    products.push(...((data ?? []) as typeof products));
    if ((data ?? []).length < PAGE) break;
  }
  const queue = products.map((product) => ({ ...product, turn: dailyTurn(product.id, day) })).sort((a, b) => a.turn.localeCompare(b.turn));
  const live = new Map<string, ShippingSettings>(), printfulRates = new Map<string, number | null>(), printfulDown = new Set<string>();
  const result = { products: 0, changed: 0, failed: 0, remaining: 0 };
  let cjFailures = 0;

  const printfulShipping = async (storeId: string, printed: number) => {
    const key = `${storeId}:${printed}`;
    if (!printfulRates.has(key)) {
      if (printfulDown.has(storeId)) return null;
      const rate = await printfulShippingRate(storeId, "US", [{ catalogVariantId: printed, quantity: 1 }]).catch((cause) => {
        // Not connected any more, or too busy: the workspace's other options would only fail the same way.
        if (!(cause instanceof HttpError) || cause.status !== 502) printfulDown.add(storeId);
        return null;
      });
      printfulRates.set(key, rate?.amount ?? null);
    }
    return printfulRates.get(key) ?? null;
  };
  const cjShipping = async (storeId: string, pid: string, sku: string | null) => {
    // CJ is down when several products in a row fail; the rest keep their figures until tomorrow.
    if (cjFailures >= 3) return null;
    try {
      const quote = await withCjLookups(storeId, async () => {
        const match = findCjVariant((await cjDetails(pid)).variants, sku);
        return match ? quoteOne(pid, match, "US") : null;
      });
      cjFailures = 0;
      return quote?.amount ?? null;
    } catch (cause) {
      if (!(cause instanceof HttpError) || cause.status !== 404) cjFailures += 1;
      return null;
    }
  };

  for (let at = 0; at < queue.length; at += AT_ONCE) {
    const group = queue.slice(at, at + AT_ONCE);
    if (late()) { result.remaining += group.length; continue; }
    const { data, error } = await db.from("product_variants").select("*").in("product_id", group.map((product) => product.id)).eq("active", true).order("position");
    if (error) throw new Error("Could not load variants");
    for (const product of group) {
      if (late()) { result.remaining += 1; continue; }
      const variants = ((data ?? []) as ProductVariant[]).filter((variant) => variant.product_id === product.id && variant.store_id === product.store_id);
      if (!variants.some((variant) => printfulVariantId(variant.supplier_sku) || cjPidFromUrl(variant.supplier_url))) continue;
      if (!live.has(product.store_id)) live.set(product.store_id, parseShippingSettings((await getStore(product.store_id))?.shipping_settings));
      const { usLive } = settingsFor(live.get(product.store_id)!, product.us_shipping);
      result.products += 1;
      for (const variant of variants) {
        const printed = printfulVariantId(variant.supplier_sku), pid = cjPidFromUrl(variant.supplier_url), saved = variant.supplier_shipping ?? null;
        if ((!printed && !pid) || late()) continue;
        if (variant.cost_source === "manual" && saved !== null && !usLive) continue;
        const amount = printed ? await printfulShipping(product.store_id, printed) : await cjShipping(product.store_id, pid!, variant.supplier_sku);
        if (amount === null) { result.failed += 1; continue; }
        if (amount === saved) continue;
        const { error: failed } = await db.from("product_variants").update({ supplier_shipping: amount }).eq("id", variant.id).eq("store_id", product.store_id);
        if (failed) result.failed += 1; else result.changed += 1;
      }
    }
  }
  return result;
}

/**
 * Saves what the supplier charges now as the cost and US shipping of a product's variants. Unless `mode` is
 * "replace", only what was never recorded is filled in, so a cost the owner typed or really paid is left
 * alone; `changed` lists variants now matched to a different supplier option, whose old figures are wrong.
 */
export async function recordSupplierCosts(storeId: string, productId: unknown, mode: unknown, changed: unknown = [], budgetMs = 40_000, start: unknown = 0) {
  const product = typeof productId === "string" ? await getCatalogProduct(productId, storeId) : null;
  if (!product || product.kind !== "physical") throw new HttpError(404, "That product doesn't exist.");
  const db = getSupabase(), started = Date.now(), rematched = new Set(Array.isArray(changed) ? changed.slice(0, 100) : []);
  const { data, error } = await db.from("product_variants").select("*").eq("store_id", storeId).eq("product_id", product.id).eq("active", true).order("position");
  if (error) throw new HttpError(503, "Costs are temporarily unavailable.");
  const printfulRates = new Map<number, number>();
  const variants = ((data ?? []) as ProductVariant[]).sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  const from = Number.isInteger(start) && (start as number) > 0 ? start as number : 0, refresh = mode === "refresh";
  const usLive = refresh && settingsFor(parseShippingSettings((await getStore(storeId))?.shipping_settings), product.us_shipping).usLive;
  let updated = 0, unmatched = 0, remaining = 0, kept = 0, next = 0;
  for (const [index, variant] of variants.entries()) {
    if (index < from) continue;
    const onlyMissing = mode !== "replace" && !refresh && !rematched.has(variant.id);
    const printed = printfulVariantId(variant.supplier_sku), pid = cjPidFromUrl(variant.supplier_url);
    if (!printed && !pid) continue;
    // Refreshing leaves what the owner typed, and what a real order cost, as they are.
    const typed = refresh && variant.cost_source === "manual", keepCost = !printed && (typed || (refresh && variant.cost_source === "order")), keepShipping = typed && !usLive;
    const hasCost = variant.unit_cost !== null && variant.unit_cost !== undefined, hasShipping = variant.supplier_shipping !== null && variant.supplier_shipping !== undefined;
    const needsCost = !printed && !((onlyMissing || keepCost) && hasCost), needsShipping = !((onlyMissing || keepShipping) && hasShipping);
    if (needsCost || needsShipping) {
      if (Date.now() - started > budgetMs) { if (!remaining) next = index; remaining += 1; continue; }
    }
    if ((keepCost && hasCost) || (keepShipping && hasShipping)) kept += 1;
    if (!needsCost && !needsShipping) continue;
    const now = new Date().toISOString(), changes: Partial<ProductVariant> = {};
    if (printed) {
      if (!printfulRates.has(printed)) printfulRates.set(printed, (await printfulShippingRate(storeId, "US", [{ catalogVariantId: printed, quantity: 1 }])).amount);
      changes.supplier_shipping = printfulRates.get(printed)!;
    } else {
      const cj = await cjDetails(pid!, (mode === "replace" || refresh) && !from && !updated && !unmatched);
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
  return { updated, unmatched, remaining, ...(refresh ? { kept } : {}), ...(remaining ? { next } : {}) };
}
