import "server-only";
import { getSupabase } from "./supabase";
import { STORE_ID } from "./store-config";

export async function recentOrders(limit = 100, storeId = STORE_ID) {
  const { data, error } = await getSupabase()
    .from("orders")
    .select("*")
    .eq("store_id", storeId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error("Could not load orders");
  return data ?? [];
}

// Fetch only overview fields. Keep older, outstanding deliveries and the latest five
// orders visible even when the selected sales window is empty.
export async function overviewOrders(storeId: string, since: Date, place: string, products: Set<string>) {
  const db = getSupabase();
  const fields =
    "id,product_id,amount_total,currency,created_at,kind,email_status,fulfillment_status,site:cart_snapshot->>storefrontId,digital:product_snapshot->>name,physical:physical_snapshot->items->0->>name,cart:cart_snapshot->lines->0->>name";
  const query = () =>
    db
      .from("orders")
      .select(fields)
      .eq("store_id", storeId)
      .order("created_at", { ascending: false })
      .order("id");
  type Row = Pick<
    import("./orders").Order,
    | "id"
    | "product_id"
    | "amount_total"
    | "currency"
    | "created_at"
    | "kind"
    | "email_status"
    | "fulfillment_status"
  > & { site: string | null; digital: string | null; physical: string | null; cart: string | null };
  const matches = (r: Row) => place === "all" || (r.site ? r.site === place : products.has(r.product_id));
  const start = since.toISOString();
  async function collect(build: () => ReturnType<typeof query>) {
    const rows: Row[] = [];
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await build().range(offset, offset + 499);
      if (error) throw new Error("Could not load sales");
      rows.push(...(data as unknown as Row[]).filter(matches));
      if (data.length < 500) break;
    }
    return rows;
  }
  const [rows, unfilled, unsent] = await Promise.all([
    collect(() => query().gte("created_at", start)),
    collect(() => query().lt("created_at", start).eq("fulfillment_status", "needs_ordering")),
    collect(() => query().lt("created_at", start).eq("email_status", "pending")),
  ]);
  const older = [...unfilled, ...unsent];
  if (rows.length < 5) {
    const recent: Row[] = [];
    for (let offset = 0; recent.length < 5; offset += 100) {
      const { data, error } = await query()
        .lt("created_at", start)
        .range(offset, offset + 99);
      if (error) throw new Error("Could not load recent orders");
      recent.push(...(data as unknown as Row[]).filter(matches));
      if (data.length < 100) break;
    }
    older.push(...recent.slice(0, 5));
  }
  rows.push(...new Map(older.map((r) => [r.id, r])).values());
  rows.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return rows;
}
