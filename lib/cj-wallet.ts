import "server-only";
import { getSupabase } from "./supabase";
import { STORE_ID } from "./store-config";
import { getDeployment } from "./env";
import { HttpError } from "./http";
import { cjBalance, cjConfigured } from "./cj";
import { variantLabel } from "./storefront";
import { supplierOf } from "./margins";
import { CJ_PENDING } from "./cj-orders";
import { reportIntegrationFailure, reportIntegrationOk, forgetIntegrationHealth } from "./integration-health";
import { buildWalletPlan, type CatalogCost, type WaitingOrder, type WalletPlan } from "./cj-wallet-plan";
import type { CatalogProduct, ProductVariant } from "./catalog.types";
import type { Order } from "./database.types";

export type CjWallet = WalletPlan & { configured: boolean; sandbox: boolean; balanceError: string | null; checkedAt: string };

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** The CJ wallet balance, what the store's CJ products cost to fulfil, and the orders waiting on it. */
export async function cjWallet(): Promise<CjWallet> {
  const configured = cjConfigured(), sandbox = !getDeployment().production, db = getSupabase();
  let balance: number | null = null, balanceError: string | null = null;
  if (!configured) balanceError = "CJ_API_KEY isn't set in this environment.";
  else {
    try { balance = await cjBalance(); }
    catch (error) { balanceError = error instanceof HttpError ? error.message : "CJ didn't answer just now."; }
  }

  const { data: productRows } = await db.from("products").select("id,name").eq("store_id", STORE_ID).eq("kind", "physical");
  const names = new Map(((productRows ?? []) as Pick<CatalogProduct, "id" | "name">[]).map((p) => [p.id, p.name]));
  const { data: variantRows } = names.size
    ? await db.from("product_variants").select("*").eq("store_id", STORE_ID).eq("active", true).in("product_id", [...names.keys()])
    : { data: [] };
  const variants = ((variantRows ?? []) as ProductVariant[]).filter((v) => supplierOf(v.supplier_url) === "cj");
  const byId = new Map(variants.map((v) => [v.id, v]));
  const catalog: CatalogCost[] = variants.map((v) => ({
    name: names.get(v.product_id) ?? "Product", label: variantLabel(v.options ?? {}) || "Default",
    unitCost: v.unit_cost ?? null, supplierShipping: v.supplier_shipping ?? null,
  }));

  const { data: orderRows } = await db.from("orders").select("id,physical_snapshot,supplier_order_ref")
    .eq("store_id", STORE_ID).eq("kind", "physical").eq("fulfillment_status", "needs_ordering").limit(500);
  const waiting: WaitingOrder[] = ((orderRows ?? []) as Pick<Order, "id" | "physical_snapshot" | "supplier_order_ref">[])
    .filter((o) => o.supplier_order_ref !== CJ_PENDING)
    .map((o) => ({
      id: o.id,
      lines: (o.physical_snapshot?.items ?? []).filter((item) => supplierOf(byId.get(item.variantId)?.supplier_url ?? item.supplierUrl) === "cj").map((item) => {
        const v = byId.get(item.variantId);
        return { unitCost: v?.unit_cost ?? null, supplierShipping: v?.supplier_shipping ?? null, quantity: item.quantity };
      }),
    }))
    .filter((o) => o.lines.length);

  return { ...buildWalletPlan({ balance, catalog, waiting }), configured, sandbox, balanceError, checkedAt: new Date().toISOString() };
}

/**
 * The daily job and admin page loads: when orders are waiting and the wallet can't pay for them, the owner
 * gets the usual alert (email at most once a day, banner, Platform controls). Clears once it's topped up.
 * Only the live store pays from the wallet; preview and development place unpaid sandbox orders.
 */
export async function checkCjWallet() {
  if (!cjConfigured() || !getDeployment().production) return { checked: false, ok: true, message: "Only the live store pays from the CJ wallet." };
  const wallet = await cjWallet();
  if (wallet.balance === null) return { checked: false, ok: true, message: wallet.balanceError ?? "CJ didn't answer." };
  forgetIntegrationHealth("cj_wallet");
  if (wallet.status === "short") {
    const message = `Your CJ balance is ${money(wallet.balance)}; ${wallet.waiting.count} waiting order${wallet.waiting.count === 1 ? "" : "s"} need about ${money(wallet.waiting.estimate)}. Add at least ${money(wallet.minimumTopUp ?? wallet.shortfall)}.`;
    await reportIntegrationFailure("cj_wallet", message);
    return { checked: true, ok: false, message };
  }
  await reportIntegrationOk("cj_wallet");
  return { checked: true, ok: true, message: `CJ balance ${money(wallet.balance)} covers the waiting orders.` };
}
