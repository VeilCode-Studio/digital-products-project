import "server-only";
import { getSupabase } from "./supabase";
import { readAllIn } from "./read-all";
import { HttpError } from "./http";
import { getStore, listProducts } from "./catalog";
import { listStorefronts } from "./storefronts";
import { storefrontMediaBase, variantLabel } from "./storefront";
import { parseStorePage } from "./store-page";
import { goalsIn, ownUsRates } from "./delivery-terms";
import { parseShippingSettings, settingsFor } from "./shipping-countries";
import { whoPays } from "./unit-margin";
import { stripeLivemode } from "./payment-connections";
import { appInstalled, shopperApps } from "./workspace-apps";
import { bundleOffers } from "./bag-codes";
import { listDiscountCodes } from "./discount-codes";
import { coveredProducts, type Offer, type Scoped } from "./code-scope";
import { saleOver, type Sale } from "./sales-shared";
import { checkFrom, describeCode, isRisky, profitWarnings, uncostedWarning, type ProfitCheck, type ProfitFacts, type ProfitProduct, type UncostedProduct } from "./profit-shared";
import type { CatalogProduct, ProductVariant } from "./catalog.types";
import type { StoreSite } from "./store-site";

// The profit check behind Run a sale, discount codes, affiliates and free shipping, on screen and for assistants.
// It reads what is live now and works out the worst order that could really happen (lib/profit-shared.ts): only
// one code fits an order, but a code, a creator's commission and free delivery can all meet on it.

/** What the merchant is deciding. Everything else is counted as it stands today. */
export type Decision =
  | { kind: "code"; code: Offer & Scoped }
  | { kind: "commission"; percent: number }
  | { kind: "free-shipping"; threshold: number; storefrontId?: string; site?: Pick<StoreSite, "productIds">; productId?: string; prices?: Map<string, number>; costs?: SubmittedCosts };

type SubmittedCosts = Map<string, { cost?: number | null; shipping?: number | null }>;
type LiveCode = Offer & Scoped & { code: string };

export function heroImage(product: CatalogProduct) {
  if (product.kind === "digital") return product.cover_path ? `/api/products/${encodeURIComponent(product.id)}/cover/${product.revision}${product.status === "draft" ? "?preview=1" : ""}` : null;
  try {
    const hero = parseStorePage(product.page, product.store_id, product.id).sections.find((section) => section.type === "hero");
    const image = hero?.type === "hero" ? hero.data.media.find((item) => item.kind === "image") : undefined;
    return image ? storefrontMediaBase() + image.path : null;
  } catch { return null; }
}

/** Codes a shopper can use now, and those of a sale that is on or about to be. */
async function liveCodes(storeId: string): Promise<LiveCode[]> {
  const [codes, sales] = await Promise.all([
    listDiscountCodes(storeId),
    getSupabase().from("sales").select("*").eq("store_id", storeId).eq("status", "on"),
  ]);
  if (sales.error) throw new HttpError(503, "Your sales couldn't be read. Please try again.");
  return [
    ...codes.filter((code) => code.usable && !code.sale_id && code.livemode === stripeLivemode()).map((code) => ({ ...code, scope: code.scope ?? "all", product_ids: code.product_ids ?? [] })),
    ...((sales.data ?? []) as Sale[]).filter((sale) => !saleOver(sale)),
  ];
}

/** The highest commission a live creator earns. Their link credits them for any product, in any of the stores. */
async function topCommission(storeId: string) {
  if (!(await appInstalled(storeId, "affiliates"))) return 0;
  const { data, error } = await getSupabase().from("affiliates").select("commission_percent").eq("store_id", storeId).eq("active", true);
  if (error) throw new HttpError(503, "Your creators couldn't be read. Please try again.");
  return Math.max(0, ...((data ?? []) as { commission_percent: number }[]).map((row) => row.commission_percent));
}

/** Everything the sums need, read once. A free-shipping amount can then be tried in the browser without asking again. */
async function readFacts(decision: Decision, storeId: string): Promise<ProfitFacts> {
  const chosen = decision.kind === "code" ? decision.code : null, goal = decision.kind === "free-shipping" ? decision : null;
  const [products, fronts, codes, commission, apps, store, rates] = await Promise.all([
    listProducts(false, undefined, storeId), listStorefronts(storeId),
    chosen ? [] : liveCodes(storeId), decision.kind === "commission" ? decision.percent : topCommission(storeId),
    shopperApps(storeId), getStore(storeId), ownUsRates(storeId),
  ]);
  const sites = new Map(fronts.flatMap((row) => { const site = row.site_published ?? row.site_draft; return site ? [[row.id, site] as const] : []; }));
  const covers = (code: Scoped, product: CatalogProduct) => {
    if (code.scope === "all") return true;
    const site = code.storefront_id && product.storefront_id === code.storefront_id ? sites.get(code.storefront_id) : null;
    return !!site && coveredProducts(code, site).has(product.id);
  };
  const members = goal?.site ? new Set(goal.site.productIds) : null;
  const selling = products.filter((product) =>
    goal ? product.kind !== "digital" && (goal.productId ? product.id === goal.productId : !members || members.has(product.id))
      : product.status === "published" && (!chosen || covers(chosen, product)));
  if (!selling.length) return { products: [], commission, codes: [] };

  const physical = selling.filter((product) => product.kind !== "digital"), settings = parseShippingSettings(store?.shipping_settings);
  // The storefronts are already here, so their amounts are read from them.
  const goals = goalsIn(physical, apps, new Map(fronts.map((row) => [row.id, row.site_published])));
  const variants = await readAllIn<ProductVariant>(physical.map((product) => product.id), (part, from, to) => getSupabase().from("product_variants").select("*").eq("store_id", storeId).eq("active", true).in("product_id", part).order("position").order("id").range(from, to),
    () => new HttpError(503, "Your costs couldn't be read. Please try again."));

  // Costs typed in the editor count before they're saved.
  const costOf = (variant: ProductVariant) => { const typed = goal?.costs?.get(variant.id); return { cost: (typed?.cost === undefined ? variant.unit_cost : typed.cost) ?? null, shipping: (typed?.shipping === undefined ? variant.supplier_shipping : typed.shipping) ?? null }; };
  return {
    commission, codes: codes.map((code) => ({ code: code.code, text: describeCode(code) })),
    products: selling.map((product): ProfitProduct => {
      const digital = product.kind === "digital";
      return {
        base: { productId: product.id, name: product.name, image: heroImage(product), currency: product.currency, digital },
        options: digital
          ? product.price_amount ? [{ id: product.id, option: null, price: product.price_amount, cost: 0, shipping: 0 }] : []
          : variants.filter((variant) => variant.product_id === product.id).map((variant) => ({ id: variant.id, option: variantLabel(variant.options ?? {}) || null, price: goal?.prices?.get(variant.id) ?? variant.price_amount, ...costOf(variant) })),
        deals: digital ? [] : bundleOffers(product),
        codes: chosen ? [{ ...offerOf(chosen), code: null, everywhere: chosen.scope === "all" }] : codes.filter((code) => covers(code, product)).map((code) => ({ ...offerOf(code), code: code.code, everywhere: code.scope === "all" })),
        delivery: digital ? { paidBy: "buyer", ownRate: null } : { paidBy: whoPays(settingsFor(settings, product.us_shipping), "US"), ownRate: product.shipping_profile_id ? rates.get(product.shipping_profile_id) ?? null : null },
        freeFrom: goals.get(product.id) ?? null,
      };
    }),
  };
}
/** Only what the sums use travels to the merchant's browser. */
const offerOf = ({ percent_off, amount_off, currency }: Offer): Offer => ({ percent_off, amount_off, currency });

export async function profitCheck(decision: Decision, storeId: string): Promise<ProfitCheck> {
  return checkFrom(await readFacts(decision, storeId), decision.kind === "free-shipping" ? { goal: decision.threshold } : decision.kind === "code" ? { chosenCode: true } : { chosenCommission: true });
}

/** The figures behind any free-shipping amount for this workspace's physical products (goalCheckFrom in lib/profit-shared.ts). */
export const goalFacts = (storeId: string): Promise<ProfitFacts> => readFacts({ kind: "free-shipping", threshold: 0 }, storeId);

/**
 * Stops a save, a resume or a publish once, so the merchant sees what it could cost before choosing to go ahead.
 * When the check itself can't be done, it says so and still lets them. `loadUncosted`: products about to go on
 * sale whose cost isn't known (lib/uncosted.ts), asked for in the same breath.
 */
export async function confirmProfit(acknowledged: unknown, load: () => Promise<ProfitCheck | null>, loadUncosted?: () => Promise<UncostedProduct[]>) {
  if (acknowledged === true) return;
  let profit: ProfitCheck | null, uncosted: UncostedProduct[];
  try { [profit, uncosted] = await Promise.all([load(), loadUncosted?.() ?? []]); } catch (error) {
    if (error instanceof HttpError && error.status < 500) throw error;
    console.error("Profit check unavailable", error instanceof Error ? error.message.slice(0, 200) : "");
    throw new HttpError(409, "The profit left on your products couldn't be worked out just now. Try again, or go ahead without it.", { error_code: "PROFIT_CHECK", profit: null });
  }
  const risky = !!profit && isRisky(profit);
  if (!risky && !uncosted.length) return;
  // The profit table already names the ones it couldn't work out.
  const told = new Set(risky ? profit!.rows.flatMap((row) => row.problem === "cost" ? [row.productId] : []) : []);
  const message = [...(risky ? profitWarnings(profit!) : []), uncostedWarning(uncosted.filter((product) => !told.has(product.productId)))].filter(Boolean).join(" ");
  const all = [...uncosted, ...(risky ? profit!.uncosted ?? [] : []).filter((product) => !uncosted.some((entry) => entry.productId === product.productId))];
  throw new HttpError(409, message, { error_code: "PROFIT_CHECK", profit: risky ? profit : null, ...(all.length ? { uncosted: all } : {}) });
}

/** The free-shipping amount a storefront is about to publish, when it's one shoppers don't have yet. */
export async function publishedGoalCheck(storeId: string, storefrontId: string | undefined, site: unknown): Promise<ProfitCheck | null> {
  const next = site as Pick<StoreSite, "freeShipping" | "productIds"> | null, threshold = next?.freeShipping?.threshold;
  if (typeof threshold !== "number" || !Array.isArray(next?.productIds)) return null;
  const live = (await listStorefronts(storeId)).find((row) => row.id === storefrontId)?.site_published;
  if (live?.freeShipping?.threshold === threshold) return null;
  if (!(await appInstalled(storeId, "free_shipping"))) return null;
  return profitCheck({ kind: "free-shipping", threshold, site: { productIds: next.productIds } }, storeId);
}

/** The same for a single-product store, whose page holds the amount. Its new prices are used, saved or not. */
export async function pageGoalCheck(storeId: string, body: Record<string, unknown>): Promise<ProfitCheck | null> {
  const threshold = (body.page as { freeShipping?: { threshold?: unknown } } | null)?.freeShipping?.threshold;
  if (typeof threshold !== "number" || typeof body.id !== "string") return null;
  const product = (await listProducts(false, undefined, storeId)).find((row) => row.id === body.id);
  if (!product || product.storefront_id) return null;
  const live = product.status === "published" ? (product.page as { freeShipping?: { threshold?: number } } | null)?.freeShipping?.threshold : undefined;
  if (live === threshold || !(await appInstalled(storeId, "free_shipping"))) return null;
  return profitCheck({ kind: "free-shipping", threshold, productId: product.id, prices: submittedPrices(body.variants), costs: submittedCosts(body.variants) }, storeId);
}

/** Costs changed in the editor but not saved yet. One that matches what was loaded is left to what's saved now. */
export function submittedCosts(variants: unknown): SubmittedCosts {
  const changed = (value: unknown, seen: unknown) => (value === null || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0)) && value !== (seen ?? null) ? value : undefined;
  return new Map((Array.isArray(variants) ? variants : []).flatMap((entry): [string, { cost?: number | null; shipping?: number | null }][] => {
    const row = (entry ?? {}) as Record<string, unknown>;
    return typeof row.id === "string" ? [[row.id, { cost: changed(row.unit_cost, row.unit_cost_seen), shipping: changed(row.supplier_shipping, row.supplier_shipping_seen) }]] : [];
  }));
}

export function submittedPrices(variants: unknown) {
  return new Map((Array.isArray(variants) ? variants : []).flatMap((entry): [string, number][] => {
    const { id, priceAmount, price_amount } = (entry ?? {}) as Record<string, unknown>, price = priceAmount ?? price_amount;
    return typeof id === "string" && typeof price === "number" && Number.isSafeInteger(price) && price > 0 ? [[id, price]] : [];
  }));
}
