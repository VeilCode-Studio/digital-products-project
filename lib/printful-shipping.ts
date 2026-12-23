import "server-only";
import { getStore } from "./catalog";
import { HttpError } from "./http";
import { printfulShippingRate } from "./printful";
import type { PrintfulShippingQuote, PrintfulShippingQuotes } from "./printful-shared";
import { isShipCountry, parseShippingSettings, type ShipCountry } from "./shipping-countries";
import { ownUsRates } from "./delivery-terms";
import { getSupabase } from "./supabase";
import { whoPays } from "./unit-margin";

// What Printful charges to deliver one of each catalogue variant, for the product builder. It is the same
// lookup checkout uses (lib/shipping-quote.ts). Nothing is estimated: a variant Printful won't quote is null.

const MAX_VARIANTS = 12, AT_ONCE = 4, CACHE_MS = 10 * 60_000;
const saved = new Map<string, { at: number; quote: PrintfulShippingQuote | null }>();

async function quoteOne(storeId: string, country: ShipCountry, id: number): Promise<PrintfulShippingQuote | null> {
  const key = `${storeId}:${country}:${id}`;
  const hit = saved.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.quote;
  let quote: PrintfulShippingQuote | null = null;
  try {
    const rate = await printfulShippingRate(storeId, country, [{ catalogVariantId: id, quantity: 1 }]);
    quote = { amount: rate.amount, minDays: rate.minDays, maxDays: rate.maxDays, customs: rate.customs };
  } catch (error) {
    // Printful answered, but has no delivery for this one. Anything else (busy, offline, signed out) is a real failure.
    if (!(error instanceof HttpError) || ![400, 404, 422].includes(error.status)) throw error;
  }
  if (saved.size > 1000) saved.clear();
  saved.set(key, { at: Date.now(), quote });
  return quote;
}

/** The US rate a new Printful product starts with: the cheapest in the workspace's first shipping profile. */
async function newProductRate(storeId: string) {
  const { data } = await getSupabase().from("shipping_profiles").select("id").eq("store_id", storeId).order("created_at").limit(1);
  const profile = (data as { id: string }[] | null)?.[0]?.id;
  return profile ? (await ownUsRates(storeId)).get(profile) ?? null : null;
}

export async function printfulShippingQuotes(storeId: string, country: unknown, variantIds: unknown): Promise<PrintfulShippingQuotes> {
  if (!isShipCountry(country)) throw new HttpError(400, "Choose a country.");
  const ids = Array.isArray(variantIds) ? [...new Set(variantIds.map(Number))] : [];
  if (!ids.length || ids.length > MAX_VARIANTS || ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) throw new HttpError(400, "Choose the sizes to price.");
  const settings = parseShippingSettings((await getStore(storeId))?.shipping_settings);
  const quotes: PrintfulShippingQuotes["quotes"] = {};
  for (let i = 0; i < ids.length; i += AT_ONCE)
    await Promise.all(ids.slice(i, i + AT_ONCE).map(async (id) => { quotes[id] = await quoteOne(storeId, country, id); }));
  const paidBy = whoPays(settings, country);
  return { quotes, paidBy, ownRate: paidBy === "own-rate" ? await newProductRate(storeId) : null };
}
