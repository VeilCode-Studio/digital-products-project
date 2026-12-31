import "server-only";
import { getStore, listProducts } from "./catalog";
import type { CatalogProduct, ShippingRate } from "./catalog.types";
import { goalsIn } from "./delivery-terms";
import { correctDelivery, deliveryPrice, parseDeliveryAnswer, typedDelivery, type DeliveryAsk, type DeliveryCorrection, type DeliveryDocument, type TypedDelivery } from "./delivery-text";
import { HttpError } from "./http";
import { readAllIn } from "./read-all";
import type { UsDelivery } from "./shipping-copy";
import { isUsRule, parseShippingSettings, usPrices, type ShippingSettings, type UsRule } from "./shipping-countries";
import { isOwnKey, parseStoreDetails } from "./store-details";
import { parseStorePage, StorePageError } from "./store-page";
import { supplierShips } from "./storefront";
import { listStorefronts } from "./storefronts";
import { getSupabase } from "./supabase";
import { shopperApps } from "./workspace-apps";

// Asks a merchant about typed delivery prices that a save or a publish would leave contradicting the real one
// (lib/delivery-text.ts). Their words only change when they agree, and going ahead without changing them is always
// possible: shoppers aren't shown a price that isn't the current one either way (lib/shipping-copy.ts).

type Rate = Pick<ShippingRate, "name" | "amount">;
type Facts = { products: CatalogProduct[]; settings: ShippingSettings; rates: Map<string, Rate[]>; supplied: Set<string>; goals: Map<string, number>; apps: readonly string[]; sites: Awaited<ReturnType<typeof listStorefronts>> };
/** What a product would have after the save. Anything left out stays as it is. */
type After = { rule?: UsRule | null; profileId?: string | null; supplied?: boolean; goal?: number | null; document?: DeliveryDocument };

const failed = () => new HttpError(503, "Your delivery settings couldn't be read. Please try again.");

async function readFacts(storeId: string, wanted?: (product: CatalogProduct) => boolean): Promise<Facts> {
  const [all, store, sites, apps, rates] = await Promise.all([
    listProducts(false, undefined, storeId), getStore(storeId), listStorefronts(storeId), shopperApps(storeId),
    getSupabase().from("shipping_rates").select("*").eq("store_id", storeId).eq("market", "US").eq("currency", "usd").eq("active", true).order("amount"),
  ]);
  if (rates.error) throw failed();
  const products = all.filter((product) => product.kind === "physical" && (!wanted || wanted(product)));
  const byProfile = new Map<string, Rate[]>();
  for (const rate of (rates.data ?? []) as ShippingRate[]) byProfile.set(rate.profile_id, [...(byProfile.get(rate.profile_id) ?? []), rate]);
  const variants = await readAllIn<{ product_id: string; supplier_sku: string | null; supplier_url: string | null }>(products.map(({ id }) => id), (part, from, to) =>
    getSupabase().from("product_variants").select("product_id,supplier_sku,supplier_url").eq("store_id", storeId).eq("active", true).in("product_id", part).order("position").order("id").range(from, to), failed);
  return {
    products, settings: parseShippingSettings(store?.shipping_settings), rates: byProfile, apps, sites,
    supplied: new Set(variants.filter(supplierShips).map((row) => row.product_id)),
    goals: goalsIn(products, apps, new Map(sites.map((site) => [site.id, site.site_published]))),
  };
}

function usOf(facts: Facts, product: CatalogProduct, after: After = {}, settings = facts.settings, rates = facts.rates): UsDelivery {
  const rule = (after.rule === undefined ? product.us_shipping : after.rule) ?? (settings.usLive ? "supplier" : "rates");
  const profile = after.profileId === undefined ? product.shipping_profile_id : after.profileId;
  const prices = usPrices((profile && rates.get(profile)) || [], rule, after.supplied ?? facts.supplied.has(product.id));
  // Without a delivery option yet there's no price to compare with.
  return { prices: prices?.length === 0 ? undefined : prices, freeFrom: (after.goal === undefined ? facts.goals.get(product.id) : after.goal) ?? null };
}
const documentOf = (product: CatalogProduct): DeliveryDocument => ({ tagline: product.tagline, page: product.page });
const key = (item: TypedDelivery) => JSON.stringify([item.was, item.now]);

/** `every`: also what was there already, for something going live. Otherwise only what this change brings about. */
function askAbout(facts: Facts, product: CatalogProduct, us: UsDelivery, { document = documentOf(product), every = false, live = product.status === "published" } = {}): DeliveryAsk[] {
  const known = every ? null : new Set(typedDelivery(documentOf(product), usOf(facts, product)).map(key));
  const items = typedDelivery(document, us).filter((item) => !known?.has(key(item)));
  return items.length ? [{ productId: product.id, name: product.name, live, price: deliveryPrice(us), items }] : [];
}

const usdRates = (rates: unknown): Rate[] => (Array.isArray(rates) ? rates as (Partial<ShippingRate> | null)[] : [])
  .flatMap((rate) => rate && rate.market === "US" && rate.active !== false && typeof rate.amount === "number" ? [{ name: String(rate.name ?? ""), amount: rate.amount }] : []);

/** A product saved from its editor, or by approving a suggestion. A shared delivery option can change other products too. */
export async function editorDelivery(storeId: string, body: Record<string, unknown>, every = body.status === "published"): Promise<DeliveryAsk[]> {
  const facts = await readFacts(storeId), product = facts.products.find((entry) => entry.id === body.id);
  if (!product || !body.page) return [];
  const site = facts.sites.find((entry) => entry.id === product.storefront_id), details = site ? parseStoreDetails(site.selling_details) : null;
  // The same choice between the product's rule and its storefront's as saveStore makes.
  const asked = isUsRule(body.usShipping) ? body.usShipping : body.usShipping === null ? null : product.us_shipping ?? null;
  const own = !details || (Array.isArray(body.ownDetails) ? body.ownDetails.filter(isOwnKey) : [...(product.own_details ?? []), ...(asked !== details.shipping && asked !== (product.us_shipping ?? null) ? ["shipping"] : [])]).includes("shipping");
  const profiles = (Array.isArray(body.profiles) ? body.profiles : []) as { id?: unknown; rates?: unknown }[];
  const rates = new Map([...facts.rates, ...profiles.flatMap((profile) => typeof profile?.id === "string" ? [[profile.id, usdRates(profile.rates)] as const] : [])]);
  const variants = (Array.isArray(body.variants) ? body.variants : []) as { active?: boolean; supplier_sku?: string | null; supplier_url?: string | null }[];
  const goal = (body.page as { freeShipping?: { threshold?: unknown } | null }).freeShipping?.threshold;
  const after: After = {
    rule: own ? asked : details!.shipping, profileId: typeof body.shippingProfileId === "string" ? body.shippingProfileId : body.shippingProfileId === null ? null : undefined,
    ...(Array.isArray(body.variants) ? { supplied: variants.some((variant) => variant && variant.active !== false && supplierShips({ supplier_sku: variant.supplier_sku ?? null, supplier_url: variant.supplier_url ?? null })) } : {}),
    ...(product.storefront_id ? {} : { goal: facts.apps.includes("free_shipping") && typeof goal === "number" ? goal : null }),
  };
  const document = { tagline: typeof body.tagline === "string" ? body.tagline : product.tagline, page: body.page };
  const changed = new Set(profiles.map((profile) => profile?.id));
  return [
    ...askAbout(facts, product, usOf(facts, product, after, facts.settings, rates), { document, every, live: body.status === "published" }),
    ...facts.products.filter((other) => other !== product && other.shipping_profile_id && changed.has(other.shipping_profile_id))
      .flatMap((other) => askAbout(facts, other, usOf(facts, other, {}, facts.settings, rates))),
  ];
}

/** One product about to go live as it was last saved. */
export async function productDelivery(storeId: string, productId: string): Promise<DeliveryAsk[]> {
  const facts = await readFacts(storeId, ({ id }) => id === productId);
  return facts.products.flatMap((product) => askAbout(facts, product, usOf(facts, product), { every: true }));
}

/** Every product a storefront is about to be published with, under the free-shipping amount it would have. */
export async function storefrontDelivery(storeId: string, site: unknown): Promise<DeliveryAsk[]> {
  const next = site as { productIds?: unknown; freeShipping?: { threshold?: unknown } | null } | null;
  if (!Array.isArray(next?.productIds)) return [];
  const chosen = new Set<unknown>(next.productIds), facts = await readFacts(storeId, ({ id }) => chosen.has(id)), threshold = next.freeShipping?.threshold;
  const goal = facts.apps.includes("free_shipping") && typeof threshold === "number" ? threshold : null;
  return facts.products.flatMap((product) => askAbout(facts, product, usOf(facts, product, { goal }), { every: true }));
}

/** Store details saved: products following them take the rule, and their shared delivery option takes the price. */
export async function detailsDelivery(storeId: string, body: Record<string, unknown>): Promise<DeliveryAsk[]> {
  const facts = await readFacts(storeId, ({ storefront_id }) => !!storefront_id && storefront_id === body.storefrontId);
  const details = parseStoreDetails(facts.sites.find((site) => site.id === body.storefrontId)?.selling_details);
  const rule = isUsRule(body.shipping) ? body.shipping : null, amount = (body.delivery as { amount?: unknown } | null | undefined)?.amount;
  const rates = new Map(facts.rates), profileId = details.shippingProfileId ?? "new";
  // The price typed here replaces the option's cheapest rate, as saving does.
  if (typeof amount === "number") rates.set(profileId, [{ name: "", amount }, ...(rates.get(profileId) ?? []).slice(1)]);
  return facts.products.flatMap((product) => askAbout(facts, product, usOf(facts, product, {
    ...((product.own_details ?? []).includes("shipping") ? {} : { rule }),
    ...(typeof amount === "number" && !product.shipping_profile_id && !facts.supplied.has(product.id) ? { profileId } : {}),
  }, facts.settings, rates)));
}

/** The account's own US setting, which every product without a rule follows. */
export async function accountDelivery(storeId: string, settings: ShippingSettings): Promise<DeliveryAsk[]> {
  const facts = await readFacts(storeId);
  return settings.usLive === facts.settings.usLive ? [] : facts.products.flatMap((product) => askAbout(facts, product, usOf(facts, product, {}, settings)));
}

/** Everything typed in these products that differs from the delivery price now. */
export async function currentDelivery(storeId: string, wanted?: (product: CatalogProduct) => boolean): Promise<DeliveryAsk[]> {
  const facts = await readFacts(storeId, wanted);
  return facts.products.flatMap((product) => askAbout(facts, product, usOf(facts, product), { every: true }));
}

export const DELIVERY_TEXT = "DELIVERY_TEXT";
/** An assistant passes on the merchant's choice in one word; the dashboard sends each correction they agreed to. */
export type DeliveryAnswer = DeliveryCorrection[] | "correct" | "keep" | null;
export const deliveryAnswer = (value: unknown): DeliveryAnswer => (value === "correct" || value === "keep" ? value : parseDeliveryAnswer(value));

/** Holds a save back until the merchant has answered. Returns the corrections they agreed to, none when they keep their text. */
export async function confirmDelivery(answer: DeliveryAnswer, load: () => Promise<DeliveryAsk[]>): Promise<DeliveryCorrection[]> {
  if (Array.isArray(answer)) return answer;
  if (answer === "keep") return [];
  let asks: DeliveryAsk[];
  try { asks = await load(); } catch (error) {
    if (error instanceof HttpError && error.status < 500) throw error;
    // Shoppers never see a price that isn't the current one, so this alone doesn't stop a save.
    console.error("Delivery text check unavailable", error instanceof Error ? error.message.slice(0, 200) : "");
    return [];
  }
  if (!asks.length) return [];
  if (answer === "correct") return asks.flatMap((ask) => ask.items.map(({ path, was, now }) => ({ productId: ask.productId, path, was, now })));
  const count = asks.reduce((sum, ask) => sum + ask.items.length, 0);
  throw new HttpError(409, `${count === 1 ? "One text on your pages gives" : `${count} texts on your pages give`} a different delivery price from your settings.`, { error_code: DELIVERY_TEXT, delivery: asks });
}

/** A document about to be saved, with what was agreed for it. */
export const correctedBody = (body: Record<string, unknown>, corrections: DeliveryCorrection[]) => {
  const own = corrections.filter((entry) => entry.productId === body.id);
  return own.length ? { ...body, ...correctDelivery({ tagline: typeof body.tagline === "string" ? body.tagline : null, page: body.page }, own) } : body;
};

function corrected(storeId: string, product: Pick<CatalogProduct, "id" | "name" | "tagline" | "page">, corrections: DeliveryCorrection[]) {
  const next = correctDelivery({ tagline: product.tagline, page: product.page }, corrections);
  try {
    if ((next.tagline ?? "").length > 200) throw new StorePageError("The tagline must be 200 characters or fewer.");
    return { tagline: next.tagline ?? "", page: parseStorePage(next.page, storeId, product.id) };
  } catch (error) {
    throw error instanceof StorePageError ? new HttpError(400, `${product.name}: ${error.message}`) : error;
  }
}

/**
 * Checks corrections to products this save isn't about, and gives back the step that writes them once it's done, so
 * text that doesn't fit stops the save before anything changes. The step says how many couldn't be written.
 */
export async function prepareCorrections(storeId: string, corrections: DeliveryCorrection[], savedHere?: unknown): Promise<() => Promise<{ deliveryTextFailed?: number }>> {
  const byProduct = new Map<string, DeliveryCorrection[]>();
  for (const entry of corrections) if (entry.productId !== savedHere) byProduct.set(entry.productId, [...(byProduct.get(entry.productId) ?? []), entry]);
  if (!byProduct.size) return async () => ({});
  const read = async () => (await listProducts(false, undefined, storeId)).filter((product) => product.kind === "physical" && byProduct.has(product.id));
  for (const product of await read()) corrected(storeId, product, byProduct.get(product.id)!);
  return async () => {
    let waiting = [...byProduct.keys()];
    // A save in between changes the revision: read again and try once more, so neither is lost.
    try {
      for (let attempt = 0; attempt < 2 && waiting.length; attempt++) {
        const products = new Map((await read()).map((product) => [product.id, product]));
        const written = await Promise.all(waiting.map(async (id) => {
          const product = products.get(id);
          if (!product) return true;
          const { data, error } = await getSupabase().from("products")
            .update({ ...corrected(storeId, product, byProduct.get(id)!), revision: product.revision + 1, updated_at: new Date().toISOString() } as never)
            .eq("store_id", storeId).eq("id", id).eq("revision", product.revision).select("id");
          return !error && !!(data as unknown[] | null)?.length;
        }));
        waiting = waiting.filter((_, index) => !written[index]);
      }
    } catch (error) { console.error("Delivery text not corrected", error instanceof Error ? error.message.slice(0, 200) : ""); }
    return waiting.length ? { deliveryTextFailed: waiting.length } : {};
  };
}
