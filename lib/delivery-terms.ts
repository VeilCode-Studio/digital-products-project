import "server-only";
import { getStore } from "./catalog";
import type { CatalogProduct } from "./catalog.types";
import { HttpError } from "./http";
import { parseFreeShipping } from "./free-shipping";
import { parseShippingSettings, settingsFor, type ShipCountry } from "./shipping-countries";
import { getSupabase } from "./supabase";
import { publishedSite } from "./storefronts";
import { shopperApps } from "./workspace-apps";
import { whoPays, type DeliveryTerms } from "./unit-margin";

// Who pays delivery for one of a product, read from its own workspace's settings the way checkout reads
// them: supplier prices or the store's own US rates, free countries, and the free-shipping goal.

type Product = Pick<CatalogProduct, "id" | "storefront_id" | "page" | "us_shipping"> & { shipping_profile_id?: string | null };

/** The store's cheapest active US rate in each shipping profile, which is the one checkout charges. */
export async function ownUsRates(storeId: string): Promise<Map<string, number>> {
  const { data, error } = await getSupabase().from("shipping_rates").select("*")
    .eq("store_id", storeId).eq("market", "US").eq("currency", "usd").eq("active", true).order("amount");
  if (error) throw new HttpError(503, "Shipping rates are temporarily unavailable.");
  const rates = new Map<string, number>();
  for (const rate of (data ?? []) as { profile_id: string; amount: number }[])
    if (!rates.has(rate.profile_id)) rates.set(rate.profile_id, rate.amount);
  return rates;
}

/** The free-shipping goal each product has: US orders only, and only while its app is installed. */
export async function freeShippingGoals(storeId: string, products: Product[]): Promise<Map<string, number>> {
  const goals = new Map<string, number>(), sites = new Map<string, number | null>();
  if (!(await shopperApps(storeId)).includes("free_shipping")) return goals;
  for (const product of products) {
    let threshold: number | null = null;
    if (product.storefront_id) {
      if (!sites.has(product.storefront_id))
        sites.set(product.storefront_id, (await publishedSite(storeId, product.storefront_id).catch(() => null))?.freeShipping?.threshold ?? null);
      threshold = sites.get(product.storefront_id)!;
    } else {
      try { threshold = parseFreeShipping((product.page as { freeShipping?: unknown } | null)?.freeShipping)?.threshold ?? null; } catch { /* an unreadable goal gives nothing free */ }
    }
    if (threshold !== null) goals.set(product.id, threshold);
  }
  return goals;
}

/** Gives the terms for goods worth `price`, for any of these products. `known`: free-shipping goals to use instead of the live ones. */
export async function deliveryTerms(storeId: string, products: Product[], country: ShipCountry = "US", known?: Map<string, number>): Promise<(productId: string, price: number) => DeliveryTerms> {
  const [store, rates] = await Promise.all([getStore(storeId), ownUsRates(storeId)]);
  const settings = parseShippingSettings(store?.shipping_settings);
  const goals = country !== "US" ? new Map<string, number>() : known ?? await freeShippingGoals(storeId, products);
  const byId = new Map(products.map((product) => [product.id, product]));
  return (productId, price) => {
    const goal = goals.get(productId), profile = byId.get(productId)?.shipping_profile_id;
    return { paidBy: whoPays(settingsFor(settings, byId.get(productId)?.us_shipping), country, goal !== undefined && price >= goal), ownRate: profile ? rates.get(profile) ?? null : null };
  };
}
