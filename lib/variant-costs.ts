import "server-only";
import type { ProductVariant } from "./catalog.types";
import { HttpError } from "./http";
import { getSupabase } from "./supabase";
import type { VariantInput } from "./store-input";

// What a merchant types as their own cost: in the product editor, in the profit table, before publishing, or
// through an assistant. A supplier's own prices are filled in by lib/supplier-costs.ts.

/** The store's save doesn't know about costs, so they're written after it by saveTypedCosts. */
export function withoutCosts(variant: VariantInput): VariantInput {
  const kept = { ...variant };
  for (const key of ["unit_cost", "unit_cost_seen", "supplier_shipping", "supplier_shipping_seen", "cost_source"] as const) delete kept[key];
  return kept;
}

type Costs = { unit_cost?: number | null; supplier_shipping?: number | null };
type Row = Pick<ProductVariant, "id" | "unit_cost" | "supplier_shipping">;

/** Writes the costs that really differ from what's saved, once per distinct set. The same figure again changes nothing, so a supplier's own price keeps its name. */
async function write(storeId: string, rows: Row[], wanted: Map<string, Costs>) {
  const now = new Date().toISOString(), groups = new Map<string, { changes: Costs & Record<string, unknown>; ids: string[] }>();
  for (const row of rows) {
    const next = wanted.get(row.id)!, cost = row.unit_cost ?? null, shipping = row.supplier_shipping ?? null;
    const changes: Costs = {
      ...(next.unit_cost !== undefined && next.unit_cost !== cost ? { unit_cost: next.unit_cost } : {}),
      ...(next.supplier_shipping !== undefined && next.supplier_shipping !== shipping ? { supplier_shipping: next.supplier_shipping } : {}),
    };
    if (!Object.keys(changes).length) continue;
    const known = (changes.unit_cost === undefined ? cost : changes.unit_cost) !== null || (changes.supplier_shipping === undefined ? shipping : changes.supplier_shipping) !== null;
    const key = JSON.stringify([changes, known]), group = groups.get(key) ?? { changes: { ...changes, cost_source: known ? "manual" : null, cost_updated_at: now, supplier_checked_at: now, supplier_alert: null }, ids: [] };
    group.ids.push(row.id); groups.set(key, group);
  }
  let saved = 0;
  for (const { changes, ids } of groups.values()) for (let at = 0; at < ids.length; at += 100) {
    const part = ids.slice(at, at + 100);
    const { error } = await getSupabase().from("product_variants").update(changes as Partial<ProductVariant>).eq("store_id", storeId).in("id", part);
    if (error) throw new HttpError(500, "Could not save the costs. Please try again.");
    saved += part.length;
  }
  return saved;
}

/** After a store's save: the costs changed since they were loaded. False when they couldn't be written, as the rest is already saved. */
export async function saveTypedCosts(storeId: string, productId: string, variants: VariantInput[]) {
  const wanted = new Map<string, Costs>();
  for (const variant of variants) {
    const costs: Costs = {
      ...(variant.unit_cost !== undefined && variant.unit_cost !== (variant.unit_cost_seen ?? null) ? { unit_cost: variant.unit_cost } : {}),
      ...(variant.supplier_shipping !== undefined && variant.supplier_shipping !== (variant.supplier_shipping_seen ?? null) ? { supplier_shipping: variant.supplier_shipping } : {}),
    };
    if (Object.keys(costs).length) wanted.set(variant.id, costs);
  }
  if (!wanted.size) return true;
  try {
    const { data, error } = await getSupabase().from("product_variants").select("*").eq("store_id", storeId).eq("product_id", productId);
    if (error) throw new Error(error.message);
    await write(storeId, ((data ?? []) as Row[]).filter((row) => wanted.has(row.id)), wanted);
    return true;
  } catch (cause) {
    console.error("Costs not saved with the store", cause instanceof Error ? cause.message.slice(0, 200) : "");
    return false;
  }
}

/** Every option a merchant can give a cost to in one go. */
export const MOST_COSTS = 1500;
const cents = (value: unknown, label: string) => {
  if (value === null || value === undefined || value === "") return undefined;
  const amount = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(amount) || amount < 0 || amount > 100_000) throw new HttpError(400, `${label} must be an amount from 0 to 100,000.`);
  return Math.round(amount * 100);
};

/** Costs typed where one was missing. What's left empty stays as it is. */
export async function saveVariantCosts(body: Record<string, unknown>, storeId: string) {
  if (!Array.isArray(body.costs) || !body.costs.length || body.costs.length > MOST_COSTS) throw new HttpError(400, "Enter at least one cost.");
  const wanted = new Map<string, Costs>();
  for (const entry of body.costs as Record<string, unknown>[]) {
    if (!entry || typeof entry.variantId !== "string") throw new HttpError(400, "Choose an option.");
    const unit_cost = cents(entry.unitCost, "Your cost"), supplier_shipping = cents(entry.supplierShipping, "Supplier shipping");
    if (unit_cost !== undefined || supplier_shipping !== undefined) wanted.set(entry.variantId, { ...(unit_cost === undefined ? {} : { unit_cost }), ...(supplier_shipping === undefined ? {} : { supplier_shipping }) });
  }
  if (!wanted.size) throw new HttpError(400, "Enter at least one cost.");
  const ids = [...wanted.keys()], rows: Row[] = [];
  for (let at = 0; at < ids.length; at += 100) {
    const { data, error } = await getSupabase().from("product_variants").select("*").eq("store_id", storeId).in("id", ids.slice(at, at + 100));
    if (error) throw new HttpError(503, "Your costs couldn't be read. Please try again.");
    rows.push(...((data ?? []) as Row[]));
  }
  if (rows.length !== wanted.size) throw new HttpError(404, "One of these options no longer exists. Reload the page and try again.");
  return { ok: true, saved: await write(storeId, rows, wanted) };
}

/** What's saved for each option on sale, for the editor to show after a supplier's prices were filled in. */
export async function savedCosts(storeId: string, productId: string) {
  const { data, error } = await getSupabase().from("product_variants").select("*").eq("store_id", storeId).eq("product_id", productId);
  if (error) throw new HttpError(503, "Costs are temporarily unavailable.");
  return ((data ?? []) as ProductVariant[]).map((row) => ({ id: row.id, unit_cost: row.unit_cost ?? null, supplier_shipping: row.supplier_shipping ?? null, cost_source: row.cost_source ?? null }));
}
