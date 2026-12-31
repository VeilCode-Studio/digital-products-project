import "server-only";
import { randomUUID } from "node:crypto";
import { getStore } from "./catalog";
import { cjPidFromUrl } from "./cj";
import { HttpError } from "./http";
import { printfulVariantId } from "./printful-shared";
import { settingsFor, isUsRule, parseShippingSettings, type UsRule } from "./shipping-countries";
import { brokenPromises, detailsComplete, isOwnKey, mergeDetails, parseStoreDetails, sameDetail, type OwnKey, type StoreDetails } from "./store-details";
import { parseShippingProfile, policiesForSave, StoreInputError } from "./store-input";
import { PoliciesError, policyProblemText } from "./store-policies";
import { getStorefrontRecord } from "./storefronts";
import { getSupabase } from "./supabase";
import type { CatalogProduct, ShippingProfile, ShippingRate } from "./catalog.types";

// The storefront's details as the merchant sees and saves them (lib/store-details.ts). Saving goes through one
// database transaction that also brings every product following them up to date (save_store_details).

export type DetailsProduct = {
  id: string; name: string; live: boolean;
  /** What it sets itself; everything else follows the storefront. */
  own: OwnKey[];
  /** Wording on its page that its settings don't keep, for the merchant to change. */
  promises: string[];
};
export type StoreDetailsData = {
  storefrontId: string; name: string; details: StoreDetails;
  /** The saved value exactly as stored: sent back with a save, so two tabs can't overwrite each other. */
  seen: Record<string, unknown>;
  complete: boolean;
  products: DetailsProduct[];
  /** The rate for products the merchant ships themselves. */
  delivery: { amount: number; minDays: number; maxDays: number } | null;
  /** The account's own rule, which a storefront without one follows. */
  accountRule: UsRule;
};

export const today = () => new Date().toISOString().slice(0, 10);

/** One storefront's details, or null for a product that isn't in a storefront. */
export async function storeDetailsFor(storeId: string, storefrontId: string | null | undefined): Promise<StoreDetails | null> {
  if (!storefrontId) return null;
  return parseStoreDetails((await getStorefrontRecord(storeId, storefrontId))?.selling_details);
}

async function defaultRate(storeId: string, profileId: string | null) {
  if (!profileId) return null;
  const { data, error } = await getSupabase().from("shipping_rates").select("*")
    .eq("store_id", storeId).eq("profile_id", profileId).eq("market", "US").eq("active", true).order("amount");
  if (error) throw new HttpError(503, "Your delivery options couldn't be loaded. Please try again.");
  return ((data ?? []) as ShippingRate[])[0] ?? null;
}

async function storefront(storeId: string, storefrontId: unknown) {
  const row = typeof storefrontId === "string" ? await getStorefrontRecord(storeId, storefrontId) : null;
  if (!row || row.deleted_at) throw new HttpError(404, "Storefront not found.");
  return row;
}

async function physicalProducts(storeId: string, storefrontId: string) {
  const { data, error } = await getSupabase().from("products").select("*")
    .eq("store_id", storeId).eq("storefront_id", storefrontId).eq("kind", "physical").is("deleted_at", null).order("sort_order");
  if (error) throw new HttpError(503, "Your products couldn't be loaded. Please try again.");
  return (data ?? []) as CatalogProduct[];
}

export async function loadStoreDetails(storeId: string, storefrontId: unknown): Promise<StoreDetailsData> {
  const row = await storefront(storeId, storefrontId);
  const details = parseStoreDetails(row.selling_details);
  const [products, rate, store, typed] = await Promise.all([
    physicalProducts(storeId, row.id), defaultRate(storeId, details.shippingProfileId), getStore(storeId),
    // Loaded here, as that module reads details through this one's helpers. The details still open without it.
    import("./delivery-check").then(({ currentDelivery }) => currentDelivery(storeId, (product) => product.storefront_id === row.id)).catch(() => []),
  ]);
  const prices = new Map(typed.map((ask) => [ask.productId, ask.items.map((item) => item.was)]));
  const accountRule: UsRule = parseShippingSettings(store?.shipping_settings).usLive ? "supplier" : "rates";
  return {
    storefrontId: row.id, name: (row.site_draft ?? row.site_published)?.name ?? "Storefront",
    details, seen: row.selling_details ?? {}, complete: detailsComplete(details.policies), accountRule,
    products: products.map((product) => ({
      id: product.id, name: product.name, live: product.status === "published", own: (product.own_details ?? []).filter(isOwnKey),
      promises: [...new Set([...(prices.get(product.id) ?? []), ...brokenPromises(product.page, product.policies, product.us_shipping ?? accountRule)])],
    })),
    delivery: rate ? { amount: rate.amount, minDays: rate.min_days, maxDays: rate.max_days } : null,
  };
}

/** Saves the delivery option for products the merchant ships themselves, keeping any other rates in it. */
async function saveDelivery(storeId: string, name: string, profileId: string | null, raw: unknown): Promise<string | null> {
  if (raw === undefined) return profileId;
  if (raw === null) return null;
  const input = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const db = getSupabase();
  let profile: ShippingProfile | null = null, rates: ShippingRate[] = [];
  if (profileId) {
    const [found, saved] = await Promise.all([
      db.from("shipping_profiles").select("*").eq("store_id", storeId).eq("id", profileId).maybeSingle(),
      db.from("shipping_rates").select("*").eq("store_id", storeId).eq("profile_id", profileId).order("position"),
    ]);
    if (found.error || saved.error) throw new HttpError(503, "Your delivery options couldn't be loaded. Please try again.");
    profile = found.data as ShippingProfile | null;
    rates = (saved.data ?? []) as ShippingRate[];
  }
  const current = rates.filter((rate) => rate.market === "US" && rate.active).sort((a, b) => a.amount - b.amount)[0];
  const amount = input.amount;
  const rateName = current && current.amount === amount ? current.name : amount === 0 ? "Free delivery" : "Standard delivery";
  let parsed;
  try {
    const rate = { id: current?.id ?? randomUUID(), market: "US", name: rateName, amount, min_days: input.minDays, max_days: input.maxDays, active: true };
    parsed = parseShippingProfile({
      id: profile?.id ?? randomUUID(), name: profile?.name ?? `${name.slice(0, 68)} delivery`,
      rates: current ? rates.map((entry) => (entry.id === current.id ? rate : entry)) : [rate, ...rates],
    });
  } catch (error) {
    if (error instanceof StoreInputError) throw new HttpError(400, error.message);
    throw error;
  }
  const { error } = await db.rpc("save_shipping_profile", { p_store_id: storeId, p_profile_id: parsed.id, p_name: parsed.name, p_rates: parsed.rates });
  if (error) throw new HttpError(503, "Your delivery option couldn't be saved. Please try again.");
  return parsed.id;
}

/** Products of the storefront that nobody else ships and that have no delivery option yet take the storefront's. */
async function giveDelivery(storeId: string, storefrontId: string, profileId: string) {
  const db = getSupabase();
  const missing = (await physicalProducts(storeId, storefrontId)).filter((product) => !product.shipping_profile_id);
  if (!missing.length) return;
  const { data } = await db.from("product_variants").select("product_id,supplier_url,supplier_sku").eq("store_id", storeId).in("product_id", missing.map((product) => product.id));
  const supplied = new Set(((data ?? []) as { product_id: string; supplier_url: string | null; supplier_sku: string | null }[]).filter(shippedBySupplier).map((row) => row.product_id));
  const ids = missing.filter((product) => !supplied.has(product.id)).map((product) => product.id);
  if (ids.length) await db.from("products").update({ shipping_profile_id: profileId }).eq("store_id", storeId).in("id", ids).is("shipping_profile_id", null);
}

/** Whether CJ or Printful ships this option, so the merchant's own delivery option never stands in for theirs. */
export const shippedBySupplier = (variant: { supplier_url?: string | null; supplier_sku?: string | null }) =>
  !!printfulVariantId(variant.supplier_sku ?? null) || !!cjPidFromUrl(variant.supplier_url ?? null);

export async function saveStoreDetails(storeId: string, body: Record<string, unknown>, options: { liveUnchanged?: boolean } = {}) {
  const row = await storefront(storeId, body.storefrontId);
  const current = parseStoreDetails(row.selling_details);
  const seen = body.seen && typeof body.seen === "object" && !Array.isArray(body.seen) ? body.seen as Record<string, unknown> : null;
  if (!seen) throw new HttpError(400, "Reload the store details and try again.");
  const products = await physicalProducts(storeId, row.id);
  const live = products.filter((product) => product.status === "published");

  let policies: Record<string, unknown>;
  try {
    // A live product that follows them needs every detail, so nothing incomplete can reach it.
    policies = policiesForSave(body.policies, null, today(), live.length > 0);
  } catch (error) {
    if (error instanceof PoliciesError) throw new HttpError(400, policyProblemText(error));
    throw error;
  }
  const shipping = body.shipping === null || body.shipping === undefined ? null : isUsRule(body.shipping) ? body.shipping : undefined;
  if (shipping === undefined) throw new HttpError(400, "Choose who pays US delivery.");
  const next: StoreDetails = { ...parseStoreDetails({ policies }), shipping, shippingProfileId: current.shippingProfileId };
  if (options.liveUnchanged) {
    const affected = live.filter((product) => {
      const own = product.own_details ?? [];
      return !sameDetail(mergeDetails(product.policies, next.policies, own, today()), product.policies)
        || (!own.includes("shipping") && (product.us_shipping ?? null) !== shipping);
    });
    if (affected.length || (body.delivery !== undefined && live.some((product) => product.shipping_profile_id && product.shipping_profile_id === current.shippingProfileId)))
      throw new HttpError(409, `This would change live products (${(affected.length ? affected : live).map((product) => product.name).slice(0, 5).join(", ")}). The merchant changes these details themselves, under Store details in the storefront.`);
  }
  // Refuse before anything is written when another tab saved first; the transaction checks again.
  if (!sameDetail(seen, row.selling_details ?? {})) throw stale();
  next.shippingProfileId = await saveDelivery(storeId, (row.site_draft ?? row.site_published)?.name ?? "Store", current.shippingProfileId, body.delivery);
  const { data, error } = await getSupabase().rpc("save_store_details", { p_store_id: storeId, p_storefront_id: row.id, p_seen: row.selling_details ?? {}, p_details: next });
  if (error) throw error.code === "PT409" ? stale() : new HttpError(503, "Your store details couldn't be saved. Please try again.");
  if (next.shippingProfileId) await giveDelivery(storeId, row.id, next.shippingProfileId);
  return { updated: Number(data ?? 0), ...(await loadStoreDetails(storeId, row.id)) };
}
const stale = () => new HttpError(409, "These details were changed in another tab. Reload to see them, then make your change again.");

/** The rule a product sells under once the account's setting fills any gap. */
export const effectiveRule = (value: unknown, rule: UsRule | null | undefined): UsRule => {
  const settings = settingsFor(parseShippingSettings(value), rule);
  return settings.usFree ? "free" : settings.usLive ? "supplier" : "rates";
};
