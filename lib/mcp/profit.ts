import "server-only";
import { HttpError } from "../http";
import { profitCheck, submittedCosts, submittedPrices } from "../profit-check";
import { profitWarnings, type ProfitCheck } from "../profit-shared";
import { appInstalled } from "../workspace-apps";
import { getCatalogProduct } from "../catalog";
import { DELIVERY_TEXT } from "../delivery-check";
import type { DeliveryAsk } from "../delivery-text";

// The merchant's own profit check (lib/profit-check.ts), as assistants read it: the same sums the dashboard shows.

export const PROFIT_ACCEPTED = "Set true only after you have told the merchant which products could lose money, or have a cost PodStore doesn't know, and they chose to go ahead";

export const DELIVERY_TEXT_CHOICE = "Only after a DELIVERY_TEXT refusal, once the merchant has seen each text: correct uses the suggested corrections, keep leaves their words as they are";

export function describeProfit(profit: ProfitCheck) {
  const warnings = profitWarnings(profit);
  return {
    profitPerSale: profit.rows.map((row) => ({
      product: row.name, option: row.option, priceCents: row.price, salePriceCents: row.salePrice, profitNowCents: row.before, profitInSaleCents: row.after,
      ...(row.atMost ? { profitIsAtMost: true } : {}), ...(row.commission ? { creatorCommissionCents: row.commission } : {}), ...(row.code ? { codeCounted: row.code } : {}),
      ...(row.worst ? { lowestOrder: { quantity: row.worst.quantity, profitCents: row.worst.profit, freeDelivery: row.worst.freeDelivery } } : {}),
      ...(row.free ? { smallestOrderWithFreeDelivery: { quantity: row.free.quantity, goodsCents: row.free.goods, profitNowCents: row.free.before, profitCents: row.free.profit } } : {}),
      ...(row.covers ? { discountCoversWholePrice: true } : {}), problem: row.problem,
    })),
    alsoCounted: profit.counted, notIncluded: profit.leavesOut,
    ...(warnings.length ? { warning: `${warnings.join(" ")} Tell the merchant.` } : {}),
  };
}

/** Beside a saved draft: what its free-shipping amount leaves. A failed check never spoils the save, and says so. */
async function goalProfit(storeId: string, load: () => Promise<ProfitCheck | null>) {
  try {
    if (!(await appInstalled(storeId, "free_shipping"))) return {};
    const profit = await load();
    return profit?.rows.length ? { freeShippingProfit: describeProfit(profit) } : {};
  } catch (error) {
    console.error("Profit check unavailable", error instanceof Error ? error.message.slice(0, 200) : "");
    return { freeShippingProfit: { warning: "The draft is saved, but the profit left with this free-shipping amount couldn't be worked out. Tell the merchant." } };
  }
}
const amountOf = (value: unknown) => {
  const threshold = (value as { freeShipping?: { threshold?: unknown } | null } | null | undefined)?.freeShipping?.threshold;
  return typeof threshold === "number" ? threshold : null;
};

export async function siteGoalProfit(storeId: string, site: Record<string, unknown>) {
  const threshold = amountOf(site);
  if (threshold === null || !Array.isArray(site.productIds)) return {};
  const productIds = site.productIds.filter((id): id is string => typeof id === "string");
  return goalProfit(storeId, () => profitCheck({ kind: "free-shipping", threshold, site: { productIds } }, storeId));
}

export async function pageGoalProfit(storeId: string, document: Record<string, unknown>) {
  const threshold = amountOf(document.page);
  if (threshold === null || typeof document.id !== "string") return {};
  const productId = document.id;
  return goalProfit(storeId, async () => {
    const product = await getCatalogProduct(productId, storeId);
    // A storefront's product follows the storefront's amount, not its own page.
    return !product || product.storefront_id ? null : profitCheck({ kind: "free-shipping", threshold, productId, prices: submittedPrices(document.variants), costs: submittedCosts(document.variants) }, storeId);
  });
}

/** Tells an assistant how to go ahead once the merchant has heard the warning. */
export async function assistantConfirm<T>(run: () => Promise<T>): Promise<T> {
  try { return await run(); } catch (error) {
    if (error instanceof HttpError && error.details?.error_code === "PROFIT_CHECK") throw new HttpError(409, `${error.message} Tell the merchant${error.details.uncosted ? " and ask what each one costs them, then save it as unit_cost and supplier_shipping on its variants with save_store_draft" : ""}. Call this again with profit_warning_accepted true only if they choose to go ahead anyway.`, { error_code: "PROFIT_CHECK" });
    if (error instanceof HttpError && error.details?.error_code === DELIVERY_TEXT) throw new HttpError(409, `${error.message} Show the merchant each text and its suggested correction, and ask whether to correct them. Then call this again with delivery_text "correct" to use every suggestion, or "keep" to leave their words as they are. Shoppers aren't shown these texts either way. ${JSON.stringify(describeDelivery(error.details.delivery as DeliveryAsk[]))}`, { error_code: DELIVERY_TEXT });
    throw error;
  }
}

const describeDelivery = (asks: DeliveryAsk[]) => asks.map((ask) => ({ product: ask.name, deliveryNow: ask.price, texts: ask.items.map((item) => ({ where: item.where, text: item.was, suggested: item.now || "remove it" })) }));
/** Beside a saved draft: typed delivery prices that its setting contradicts. Never fails the save. */
export async function deliveryNotice(load: () => Promise<DeliveryAsk[]>) {
  try {
    const asks = await load();
    return asks.length ? { deliveryText: { warning: "These texts give a delivery price the settings don't. Shoppers aren't shown them. Tell the merchant and offer to correct them; don't change their words without asking.", products: describeDelivery(asks) } } : {};
  } catch { return {}; }
}
