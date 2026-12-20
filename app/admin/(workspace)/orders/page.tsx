import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { getStore, listProducts } from "@/lib/catalog";
import { listStorefronts } from "@/lib/storefronts";
import { getSupabase } from "@/lib/supabase";
import { RECOVERY_DAYS } from "@/lib/abandoned";
import { NavSection } from "@/components/admin-nav";
import { artwork } from "@/components/catalog-list";
import { OrdersTable, type Purchase, type Recovery } from "@/components/orders-table";
import "../../workspace-summary.css";
import "../../order-history.css";

export const dynamic = "force-dynamic";

const batch = 500;
async function purchases(storeId: string) {
  const rows: Purchase[] = [];
  for (let offset = 0; ; offset += batch) {
    const { data, error } = await getSupabase()
      .from("orders")
      .select(
        "id, stripe_session_id, email, customer_name, product_id, amount_total, currency, created_at, kind, email_status, fulfillment_status, product_snapshot, physical_snapshot, cart_snapshot",
      )
      .eq("store_id", storeId)
      .order("created_at", { ascending: false })
      .order("id")
      .range(offset, offset + batch - 1);
    if (error) throw new Error("Could not load orders");
    for (const o of data) {
      const lines = o.cart_snapshot?.lines ?? o.physical_snapshot?.items;
      rows.push({
        id: o.id,
        session: o.stripe_session_id,
        reference: "#" + o.stripe_session_id.slice(-8).toUpperCase(),
        email: o.email,
        customer: o.customer_name?.trim() || "",
        productId: o.product_id,
        site: o.cart_snapshot?.storefrontId,
        product:
          lines?.map((l) => l.name + (l.quantity > 1 ? " × " + l.quantity : "")).join(", ") ||
          o.product_snapshot?.name ||
          "",
        amount: o.amount_total,
        currency: o.currency,
        date: o.created_at,
        kind: o.kind,
        email_status: o.email_status,
        fulfillment_status: o.fulfillment_status,
      });
    }
    if (data.length < batch) return rows;
  }
}
async function recoveries(storeId: string, now: number) {
  const rows: Recovery[] = [];
  const since = new Date(now - RECOVERY_DAYS * 86400000).toISOString();
  for (let offset = 0; ; offset += batch) {
    const { data, error } = await getSupabase()
      .from("checkouts")
      .select(
        "id, product_id, product_slug, kind, product_snapshot, physical_snapshot, cart_snapshot, amount, currency, quantity, expired_at, recovery_email, recovery_url",
      )
      .eq("store_id", storeId)
      .gte("expired_at", since)
      .is("recovered_at", null)
      .order("expired_at", { ascending: false })
      .order("id")
      .range(offset, offset + batch - 1);
    if (error) throw new Error("Could not load abandoned checkouts");
    for (const c of data) {
      if (!c.expired_at) continue;
      const lines = c.cart_snapshot?.lines ?? c.physical_snapshot?.items;
      rows.push({
        id: c.id,
        productId: c.product_id,
        site: c.cart_snapshot?.storefrontId,
        kind: c.kind,
        product: lines?.map((l) => l.name).join(", ") || c.product_snapshot?.name || c.product_slug,
        quantity: lines?.[0]?.quantity ?? c.quantity ?? 1,
        amount: c.amount,
        currency: c.currency,
        date: c.expired_at,
        email: c.recovery_email ?? null,
        recoveryUrl: c.recovery_url?.startsWith("https://") ? c.recovery_url : null,
      });
    }
    if (data.length < batch) return rows;
  }
}
export default async function OrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const requested = (await searchParams).order;
  const focus = typeof requested === "string" && /^[0-9a-f-]{36}$/i.test(requested) ? requested : undefined;
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const now = new Date().getTime();
  const [store, products, sites, orders, abandoned] = await Promise.all([
    getStore(storeId),
    listProducts(false, undefined, storeId),
    listStorefronts(storeId),
    purchases(storeId),
    recoveries(storeId, now),
  ]);
  const catalog = new Map(products.map((p) => [p.id, p]));
  const images = new Map<string, string | null>();
  function decorate<T extends Purchase | Recovery>(row: T) {
    const p = catalog.get(row.productId);
    if (p && !images.has(p.id)) images.set(p.id, artwork(p));
    return {
      ...row,
      product: row.product || p?.name || row.productId,
      site: row.site ?? p?.storefront_id ?? (p ? "standalone" : "unknown"),
      src: images.get(row.productId) ?? null,
    };
  }
  return (
    <>
      <NavSection href="/admin/orders" />
      <OrdersTable
        key={focus ?? "all"}
        focus={focus}
        orders={orders.map(decorate)}
        abandoned={abandoned.map(decorate)}
        now={now}
        days={RECOVERY_DAYS}
        storeName={store.name}
        stores={sites.map((s) => ({
          value: s.id,
          label: (s.site_draft ?? s.site_published)?.name || "Untitled storefront",
        }))}
      />
    </>
  );
}
