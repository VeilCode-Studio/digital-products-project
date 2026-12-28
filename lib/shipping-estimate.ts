import "server-only";
import { getPublishedProductById, getStore } from "./catalog";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { shipsFree, type FreeShipping } from "./free-shipping";
import { publishedSite } from "./store-sites";
import { parseStorePage, discountedUnit, offerFor } from "./store-page";
import { shopperApps } from "./workspace-apps";
import { parseStorePolicies } from "./store-policies";
import { arrivalDays, type DayRange } from "./delivery-days";
import { inCountry, parseShippingSettings, shipsTo, type ShipCountry } from "./shipping-countries";
import { quoteShipping, type QuoteLine, type ShippingQuote } from "./shipping-quote";
import type { CartSelection } from "./cart-types";

// The delivery price shown before checkout, worked out the way checkout charges it (lib/cart-checkout.ts
// and lib/physical-checkout.ts). It only informs: checkout prices the order again on the server.
// The days it returns run from ordering to arrival: the slowest processing time in the bag, then the transit.

export async function estimateShipping(storeId: string, storefrontId: string | undefined, items: CartSelection[], wanted: ShipCountry | null, detected: ShipCountry | null) {
  const settings = parseShippingSettings((await getStore(storeId))?.shipping_settings);
  const countries = shipsTo(settings);
  const country = [wanted, detected].find((code): code is ShipCountry => !!code && countries.includes(code)) ?? "US";

  const lines: QuoteLine[] = [];
  let goods = 0;
  let goal: FreeShipping | undefined;
  let processing: DayRange | null = { min: 0, max: 0 };
  for (const item of items) {
    const product = await getPublishedProductById(item.productId);
    if (!product || product.store_id !== storeId) throw new HttpError(409, "An item is no longer available from this store.");
    if (product.kind !== "physical" || !item.variantId || !product.shipping_profile_id) continue;
    const { data: variant, error } = await getSupabase().from("product_variants").select("*")
      .eq("id", item.variantId).eq("product_id", product.id).eq("store_id", storeId).eq("active", true).maybeSingle();
    if (error) throw new HttpError(503, "Product options could not be checked.");
    if (!variant) throw new HttpError(409, "A selected option is no longer available.");
    let unit = variant.price_amount;
    try {
      const page = parseStorePage(product.page, storeId, product.id);
      const hero = page.sections.find((section) => section.type === "hero");
      unit = discountedUnit(unit, offerFor(hero?.type === "hero" ? hero.data.offers : [], item.quantity));
      // A single-product store's own free-shipping goal; a storefront's is read below.
      if (!storefrontId && !product.storefront_id && page.freeShipping && (await shopperApps(storeId)).includes("free_shipping")) goal = page.freeShipping;
    } catch { /* An unfinished page has no offers; checkout says why it can't sell it. */ }
    goods += unit * item.quantity;
    try {
      const { min, max } = parseStorePolicies(product.policies).processingDays;
      if (processing) processing = { min: Math.max(processing.min, min), max: Math.max(processing.max, max) };
    } catch { processing = null; }
    lines.push({ name: product.name, profileId: product.shipping_profile_id, quantity: item.quantity, supplierSku: variant.supplier_sku, supplierUrl: variant.supplier_url, us: product.us_shipping });
  }
  if (!lines.length) return { countries, country, quote: null };
  if (storefrontId) goal = (await publishedSite(storeId, storefrontId))?.freeShipping ?? undefined;

  const free = country === "US" && shipsFree(goods, goal);
  const quote: ShippingQuote = await quoteShipping(storeId, country, lines, settings, free)
    .catch((cause) => {
      if (cause instanceof HttpError) throw new HttpError(cause.status, cause.message, { country, countries });
      throw new HttpError(503, `We couldn't price delivery to ${inCountry(country)} just now.`, { country, countries });
    });
  const days = arrivalDays(quote, processing);
  return { countries, country, quote: { amount: free ? 0 : quote.amount, minDays: days?.min ?? null, maxDays: days?.max ?? null } };
}
