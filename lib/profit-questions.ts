import "server-only";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { parseScope } from "./code-targets";
import { parseOffer, type DiscountCode } from "./discount-codes";
import { FREE_SHIPPING_MAX, FREE_SHIPPING_MIN } from "./free-shipping";
import { profitCheck, submittedCosts, submittedPrices } from "./profit-check";
import type { Affiliate } from "./database.types";

// The four questions a merchant's screens ask the profit check (lib/profit-check.ts), read strictly from what
// was typed. Each answers for this workspace's own products only.

type Body = Record<string, unknown>;
const everywhere = { scope: "all" as const, storefront_id: null, collection_id: null, product_ids: [] };

/** A code that isn't saved yet. */
export async function codeCheck(body: Body, storeId: string) {
  const scope = !body.scope || body.scope === "all" ? everywhere : await parseScope(body, storeId);
  return profitCheck({ kind: "code", code: { ...parseOffer(body), scope: scope.scope, storefront_id: scope.storefront_id, collection_id: scope.collection_id, product_ids: scope.product_ids } }, storeId);
}

async function own<T>(table: "discount_codes" | "affiliates", id: unknown, storeId: string) {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data, error } = await getSupabase().from(table).select("*").eq("store_id", storeId).eq("id", id).maybeSingle();
  if (error) throw new HttpError(503, "That couldn't be read. Please try again.");
  return data as T | null;
}

/** A paused code about to be switched back on. A missing one, or a sale's, is left for the switch itself to refuse. */
export async function savedCodeCheck(id: unknown, storeId: string) {
  const code = await own<DiscountCode>("discount_codes", id, storeId);
  return code && !code.sale_id && !code.active ? profitCheck({ kind: "code", code: { ...code, scope: code.scope ?? "all", product_ids: code.product_ids ?? [] } }, storeId) : null;
}

export function parseCommission(value: unknown) {
  const percent = Number(value);
  if (!Number.isInteger(percent) || percent < 1 || percent > 90) throw new HttpError(400, "Choose a commission from 1% to 90%.");
  return percent;
}
export const commissionCheck = async (body: Body, storeId: string) => profitCheck({ kind: "commission", percent: parseCommission(body.commissionPercent) }, storeId);
export async function savedCommissionCheck(id: unknown, storeId: string) {
  const creator = await own<Affiliate>("affiliates", id, storeId);
  return creator && !creator.active ? profitCheck({ kind: "commission", percent: creator.commission_percent }, storeId) : null;
}

/** An amount for free US delivery, in a storefront's bag (its products as they are on screen) or in a single-product store. */
export async function freeShippingCheck(body: Body, storeId: string) {
  const threshold = body.threshold;
  if (typeof threshold !== "number" || !Number.isInteger(threshold) || threshold < FREE_SHIPPING_MIN || threshold > FREE_SHIPPING_MAX) throw new HttpError(400, "Set free shipping from $1 to $10,000.");
  if (typeof body.productId === "string") return profitCheck({ kind: "free-shipping", threshold, productId: body.productId, prices: submittedPrices(body.variants), costs: submittedCosts(body.variants) }, storeId);
  if (!Array.isArray(body.productIds)) throw new HttpError(400, "Choose a storefront or a product.");
  return profitCheck({ kind: "free-shipping", threshold, site: { productIds: body.productIds.filter((id): id is string => typeof id === "string").slice(0, 2_000) } }, storeId);
}
