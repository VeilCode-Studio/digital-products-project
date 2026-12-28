import "server-only";
import { getStore, listProducts } from "./catalog";
import { deliveryOptions, ruleRates, US_ONLY } from "./shipping-countries";
import { getSupabase } from "./supabase";
import { parseStorePolicies } from "./store-policies";
import type { ShippingRate } from "./catalog.types";
import type { StoreSite } from "./store-site";
import type { PhysicalTerms, StorefrontGoods } from "./storefront-legal";

/**
 * What a storefront sells, with each physical product's policy settings and US shipping rates. If it can't
 * be read, the pages fall back to neutral physical wording rather than promising downloads.
 */
export async function storefrontGoods(storeId: string, site: StoreSite, published = true): Promise<StorefrontGoods> {
  try {
    const listed = (await listProducts(published, undefined, storeId, site.id)).filter((product) => site.productIds.includes(product.id));
    const physical = listed.filter((product) => product.kind === "physical");
    const profiles = [...new Set(physical.flatMap((product) => product.shipping_profile_id ? [product.shipping_profile_id] : []))];
    let rates: ShippingRate[] = [];
    if (profiles.length) {
      const { data, error } = await getSupabase().from("shipping_rates").select("*")
        .eq("store_id", storeId).in("profile_id", profiles).eq("market", "US").eq("active", true).order("position");
      if (error) throw new Error("Could not load shipping rates");
      rates = (data ?? []) as ShippingRate[];
    }
    const shipping = physical.length ? (await getStore(storeId))?.shipping_settings : null;
    const delivery = physical.length ? deliveryOptions(shipping) : US_ONLY;
    const terms = physical.flatMap((product): PhysicalTerms[] => {
      const own = ruleRates(rates.filter((rate) => rate.profile_id === product.shipping_profile_id), product.us_shipping)
        .map((rate) => ({ name: rate.name, amount: rate.amount, minDays: rate.min_days, maxDays: rate.max_days }));
      try {
        return own.length ? [{ name: product.name, currency: product.currency, rates: own, policies: parseStorePolicies(product.policies),
          ...(product.us_shipping ? { quotedUs: deliveryOptions(shipping, product.us_shipping).quotedUs } : {}) }] : [];
      } catch {
        return [];
      }
    });
    return { digital: listed.some((product) => product.kind === "digital"), physical: physical.length > 0, terms, abroad: delivery.abroad, quotedUs: delivery.quotedUs };
  } catch (cause) {
    console.error("Storefront policies unavailable", { storefrontId: site.id, cause: cause instanceof Error ? cause.message : cause });
    return { digital: false, physical: true, terms: [] };
  }
}
