import "server-only";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { withCjLookups } from "./cj-connections";
import { cjCacheKey, cjConfigured, cjPidFromUrl, cjShippingQuotes, cjVariantPrices, type CjVariantPrice } from "./cj";
import { matchCjVariant } from "./margins";
import { printfulShippingRate } from "./printful";
import { printfulVariantId } from "./printful-shared";
import { inCountry, settingsFor, type ShipCountry, type ShippingSettings, type UsRule } from "./shipping-countries";

// The delivery price for a set of items to one country, from whoever ships them: Printful for printed
// items, CJ for CJ items, and the store's own US rates for everything else. In the US the store's own rates
// cover every item unless it chose supplier prices. The buyer pays the supplier's charge unless the store
// offers that country free. A supplier that can't answer stops the sale: a saved rate can be lower than the
// real postage (often $0), which the store would then pay.

export type QuoteLine = {
  name: string; profileId: string; quantity: number; supplierSku: string | null; supplierUrl: string | null;
  /** The product's own rule for US delivery (products.us_shipping); without one the account's setting applies. */
  us?: UsRule | null;
};
/** Days are the supplier's own transit estimate, or null when it gave none: a date is never made up. */
export type ShippingQuote = { amount: number; minDays: number | null; maxDays: number | null };

const CACHE_MS = 10 * 60_000;
const quotes = new Map<string, { at: number; quote: ShippingQuote }>();
const variants = new Map<string, { at: number; prices: CjVariantPrice[] | null }>();

async function cjPrices(pid: string) {
  const key = cjCacheKey(pid), saved = variants.get(key);
  if (saved && Date.now() - saved.at < CACHE_MS * 6) return saved.prices;
  const prices = await cjVariantPrices(pid);
  if (variants.size > 500) variants.clear();
  variants.set(key, { at: Date.now(), prices });
  return prices;
}

async function cjPart(country: ShipCountry, lines: QuoteLine[]): Promise<ShippingQuote> {
  if (!cjConfigured()) throw new Error("CJ is not set up");
  const items: { vid: string; quantity: number; usStock: number }[] = [];
  for (const line of lines) {
    const prices = await cjPrices(cjPidFromUrl(line.supplierUrl)!);
    if (!prices?.length) throw new Error(`CJ no longer lists ${line.name}`);
    const match = matchCjVariant(prices, line.supplierSku);
    // A listing imported without a chosen option still has to be priced. Options of one product weigh much
    // the same, so the dearest stands in, shipped from China. Ordering it still needs the exact option.
    const priced = match ?? prices.reduce((dearest, price) => (price.cost > dearest.cost ? price : dearest));
    items.push({ vid: priced.vid, quantity: line.quantity, usStock: match?.usStock ?? 0 });
  }
  const products = items.map(({ vid, quantity }) => ({ vid, quantity }));
  // CJ's US warehouse only when it holds every item, as the order will be placed (lib/cj-orders.ts).
  const fromUs = country === "US" && items.every((item) => item.usStock >= item.quantity);
  let found = await cjShippingQuotes(fromUs ? "US" : "CN", null, products, country);
  if (!found.length && fromUs) found = await cjShippingQuotes("CN", null, products, country);
  const cheapest = found[0];
  if (!cheapest) throw new Error("CJ has no delivery method");
  return { amount: cheapest.cost, minDays: cheapest.minDays, maxDays: cheapest.maxDays };
}

async function printfulPart(storeId: string, country: ShipCountry, lines: QuoteLine[]): Promise<ShippingQuote> {
  const rate = await printfulShippingRate(storeId, country, lines.map((line) => ({ catalogVariantId: printfulVariantId(line.supplierSku)!, quantity: line.quantity })));
  return { amount: rate.amount, minDays: rate.minDays, maxDays: rate.maxDays };
}

/** The store's own cheapest US rate for each shipping profile, added together, as the bag has always charged. */
async function ownUsPart(storeId: string, lines: QuoteLine[]): Promise<ShippingQuote> {
  const total = { amount: 0, minDays: 1, maxDays: 1 };
  for (const profileId of new Set(lines.map((line) => line.profileId))) {
    const { data, error } = await getSupabase().from("shipping_rates").select("*")
      .eq("store_id", storeId).eq("profile_id", profileId).eq("market", "US").eq("currency", "usd").eq("active", true).order("amount");
    if (error) throw new HttpError(503, "Shipping could not be checked.");
    const rate = data?.[0];
    if (!rate) throw new HttpError(409, "Delivery is not available for an item in your bag.");
    total.amount += rate.amount;
    total.minDays = Math.max(total.minDays, rate.min_days);
    total.maxDays = Math.max(total.maxDays, rate.max_days);
  }
  return total;
}

/** `alreadyFree`: the order earned free delivery (lib/free-shipping.ts), so the price is only for reference. */
export async function quoteShipping(storeId: string, country: ShipCountry, lines: QuoteLine[], settings: ShippingSettings, alreadyFree = false): Promise<ShippingQuote> {
  const key = JSON.stringify([storeId, country, settings, lines.map((line) => [line.profileId, line.supplierSku, line.supplierUrl, line.quantity, ...(line.us ? [line.us] : [])])]);
  const saved = quotes.get(key);
  if (saved && Date.now() - saved.at < CACHE_MS) return saved.quote;

  const printed: QuoteLine[] = [], cj: QuoteLine[] = [], own: QuoteLine[] = [], paid: QuoteLine[] = [];
  for (const line of lines) {
    const { usLive, usFree } = settingsFor(settings, line.us);
    if (country === "US" && usFree) paid.push(line);
    else if (country === "US" && !usLive) own.push(line);
    else if (printfulVariantId(line.supplierSku)) printed.push(line);
    else if (cjPidFromUrl(line.supplierUrl)) cj.push(line);
    else own.push(line);
  }
  if (own.length && country !== "US")
    throw new HttpError(409, `${own[0].name} can't be delivered to ${inCountry(country)} yet. Remove it or choose another country.`);

  let fellBack = false;
  const fromSupplier = async (group: QuoteLine[], ask: () => Promise<ShippingQuote>) => {
    try {
      return await ask();
    } catch (cause) {
      console.warn("Supplier delivery quote failed", { storeId, country, cause: cause instanceof Error ? cause.message : cause });
      // With nothing to charge, the store's own rates can still say how long delivery takes.
      if (country !== "US" || !alreadyFree) throw new HttpError(503, `We couldn't price delivery to ${inCountry(country)} just now. Please try again in a moment.`);
      fellBack = true;
      return ownUsPart(storeId, group);
    }
  };
  const parts: ShippingQuote[] = [];
  if (printed.length) parts.push(await fromSupplier(printed, () => printfulPart(storeId, country, printed)));
  if (cj.length) parts.push(await fromSupplier(cj, () => withCjLookups(storeId, () => cjPart(country, cj))));
  if (own.length) parts.push(await ownUsPart(storeId, own));
  // The store pays for these, so only their delivery time is needed.
  if (paid.length) parts.push({ ...(await ownUsPart(storeId, paid)), amount: 0 });

  const free = country !== "US" && settings.countries[country]?.free === true;
  // The order has arrived when its slowest part has, which nobody knows if one supplier gave no estimate.
  const known = parts.flatMap(({ minDays, maxDays }) => (minDays !== null && maxDays ? [{ minDays, maxDays }] : []));
  const timed = known.length === parts.length;
  const quote: ShippingQuote = {
    amount: free ? 0 : parts.reduce((sum, part) => sum + part.amount, 0),
    minDays: timed ? Math.max(1, ...known.map((part) => part.minDays)) : null,
    maxDays: timed ? Math.max(1, ...known.map((part) => part.maxDays)) : null,
  };
  // A stand-in price is not kept, so the supplier is asked again next time.
  if (!fellBack) {
    if (quotes.size > 500) quotes.clear();
    quotes.set(key, { at: Date.now(), quote });
  }
  return quote;
}
