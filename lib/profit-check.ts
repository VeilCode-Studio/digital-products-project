import "server-only";
import { getSupabase } from "./supabase";
import { readAllIn } from "./read-all";
import { HttpError } from "./http";
import { listProducts } from "./catalog";
import { listStorefronts } from "./storefronts";
import { storefrontMediaBase, variantLabel } from "./storefront";
import { parseStorePage } from "./store-page";
import { deliveryTerms, freeShippingGoals } from "./delivery-terms";
import { stripeLivemode } from "./payment-connections";
import { appInstalled } from "./workspace-apps";
import { bundleOffers } from "./bag-codes";
import { listDiscountCodes } from "./discount-codes";
import { coveredProducts, type Offer, type Scoped } from "./code-scope";
import { saleOver, type Sale } from "./sales-shared";
import { describeCode, isRisky, MOST_UNCOSTED, profitRow, profitWarnings, summarise, uncostedWarning, type CodeOffer, type OptionInput, type ProfitCheck, type UncostedProduct } from "./profit-shared";
import { formatMoney } from "./store-config";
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

export async function profitCheck(decision: Decision, storeId: string): Promise<ProfitCheck> {
  const chosen = decision.kind === "code" ? decision.code : null, goal = decision.kind === "free-shipping" ? decision : null;
  const [products, fronts, codes, commission] = await Promise.all([
    listProducts(false, undefined, storeId), listStorefronts(storeId),
    chosen ? [] : liveCodes(storeId), decision.kind === "commission" ? decision.percent : topCommission(storeId),
  ]);
  const sites = new Map(fronts.flatMap((row) => { const site = row.site_published ?? row.site_draft; return site ? [[row.id, site] as const] : []; }));
  const covers = (code: Scoped, product: CatalogProduct) => {
    if (code.scope === "all") return true;
    const site = code.storefront_id && product.storefront_id === code.storefront_id ? sites.get(code.storefront_id) : null;
    return !!site && coveredProducts(code, site).has(product.id);
  };
  const members = goal?.site ? new Set(goal.site.productIds) : null;
  const selling = products.filter((product) =>
    goal ? product.kind !== "digital" && (goal.productId ? product.id === goal.productId : !!members?.has(product.id))
      : product.status === "published" && (!chosen || covers(chosen, product)));
  if (!selling.length) return summarise([], [], []);

  const physical = selling.filter((product) => product.kind !== "digital"), goals = await freeShippingGoals(storeId, physical);
  const [variants, termsNow, terms] = await Promise.all([
    readAllIn<ProductVariant>(physical.map((product) => product.id), (part, from, to) => getSupabase().from("product_variants").select("*").eq("store_id", storeId).eq("active", true).in("product_id", part).order("position").order("id").range(from, to),
      () => new HttpError(503, "Your costs couldn't be read. Please try again.")),
    deliveryTerms(storeId, physical, "US", goals),
    goal ? deliveryTerms(storeId, physical, "US", new Map(physical.map((product) => [product.id, goal.threshold]))) : null,
  ]);

  // Costs typed in the editor count before they're saved.
  const costOf = (variant: ProductVariant) => { const typed = goal?.costs?.get(variant.id); return { cost: (typed?.cost === undefined ? variant.unit_cost : typed.cost) ?? null, shipping: (typed?.shipping === undefined ? variant.supplier_shipping : typed.shipping) ?? null }; };
  const used = new Set<string>();
  let freeDelivery = false, deliveryFee = false, stock = false;
  const rows = selling.flatMap((product) => {
    const digital = product.kind === "digital";
    const options: OptionInput[] = digital
      ? product.price_amount ? [{ option: null, price: product.price_amount, cost: 0, shipping: 0 }] : []
      : variants.filter((variant) => variant.product_id === product.id).map((variant) => ({ option: variantLabel(variant.options ?? {}) || null, price: goal?.prices?.get(variant.id) ?? variant.price_amount, ...costOf(variant) }));
    const offers: CodeOffer[] = chosen ? [{ ...chosen, code: null, everywhere: chosen.scope === "all" }]
      : codes.filter((code) => covers(code, product)).map((code) => ({ ...code, everywhere: code.scope === "all" }));
    const none = { paidBy: "buyer" as const, ownRate: null }, now = (goods: number) => digital ? none : termsNow(product.id, goods);
    const row = profitRow({
      base: { productId: product.id, name: product.name, image: heroImage(product), currency: product.currency, digital },
      options, deals: digital ? [] : bundleOffers(product), codes: offers, alwaysCode: !!chosen, goal: !!goal, commission, termsNow: now, terms: digital || !terms ? now : (goods) => terms(product.id, goods),
    });
    if (!row) return [];
    if (row.code) used.add(row.code);
    if (!digital) { stock = true; freeDelivery ||= goals.has(product.id); deliveryFee ||= options.some((option) => option.shipping === null); }
    return [row];
  });

  const counted = [
    ...codes.filter((code) => used.has(code.code)).slice(0, 3).map(describeCode),
    ...(decision.kind !== "commission" && commission ? [`${commission}% to a creator`] : []),
    ...(!goal && freeDelivery ? [goals.size === 1 || new Set(goals.values()).size === 1 ? `free US delivery from ${formatMoney([...goals.values()][0], "usd")}` : "free US delivery over each store's amount"] : []),
  ];
  const leavesOut = [
    ...(stock ? ["Delivery is your supplier's saved US price for one item. Several items in one order, or another country, can cost more."] : []),
    ...(deliveryFee ? ["Some delivery prices aren't saved yet. Where the buyer pays the supplier's price, the card fee on it is left out."] : []),
    "Each line is an order of one product. Mixed bags, refunds, ads and sales tax aren't included.",
  ];
  const asked = new Map(rows.flatMap((row) => row.problem === "cost" || row.problem === "delivery" ? [[row.productId, row.problem] as const] : []));
  const uncosted = physical.filter((product) => asked.has(product.id)).slice(0, MOST_UNCOSTED).map((product): UncostedProduct => ({
    productId: product.id, name: product.name, currency: product.currency,
    options: variants.filter((variant) => variant.product_id === product.id && (costOf(variant).cost === null || (asked.get(product.id) === "delivery" && costOf(variant).shipping === null))).map((variant) => {
      const price = goal?.prices?.get(variant.id) ?? variant.price_amount;
      return { id: variant.id, option: variantLabel(variant.options ?? {}) || null, price, ...costOf(variant), terms: (terms ?? termsNow)(product.id, price) };
    }),
  }));
  return { ...summarise(rows, counted, leavesOut), ...(uncosted.length ? { uncosted } : {}) };
}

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
