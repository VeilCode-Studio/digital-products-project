import "server-only";
import { getSupabase } from "./supabase";
import { STORE_ID } from "./store-config";
import { computeAnalytics, periods, type AnalyticsCheckout, type AnalyticsOrder, type Filters, type SourceLookups } from "./analytics";
import { parseArrival } from "./arrival";

/** Each order's checkout (affiliate, short link, arrival) and the workspace's pop-up codes, for sales by source. */
async function sourceLookups(orders: AnalyticsOrder[], storeId: string): Promise<SourceLookups> {
  const db = getSupabase();
  const sessions = [...new Set(orders.map((o) => o.stripe_session_id).filter(Boolean))];
  const checkouts: SourceLookups["checkouts"] = new Map();
  for (let i = 0; i < sessions.length; i += 200) {
    const { data } = await db.from("checkouts").select("stripe_session_id, affiliate_code, link_slug, arrival").eq("store_id", storeId).in("stripe_session_id", sessions.slice(i, i + 200));
    for (const row of (data ?? []) as { stripe_session_id: string; affiliate_code: string | null; link_slug: string | null; arrival: unknown }[])
      checkouts.set(row.stripe_session_id, { affiliate_code: row.affiliate_code, link_slug: row.link_slug, arrival: parseArrival(row.arrival) });
  }
  const { data: popups } = await db.from("popup_campaigns").select("discount_code, sale_id").eq("store_id", storeId).not("discount_code", "is", null);
  // A sale's code is in its email, link and announcement too, so it doesn't say the pop-up made the sale.
  const popupCodes = new Set(((popups ?? []) as { discount_code: string; sale_id?: string | null }[]).filter((p) => !p.sale_id).map((p) => p.discount_code.toUpperCase()));
  return { checkouts, popupCodes };
}

const PAGE = 1000;
/** A hard ceiling so a very busy store can't turn one page view into an unbounded read. */
const MAX_ROWS = 20_000;
const ORDER_COLUMNS = "id, stripe_session_id, discount_code, product_id, email, amount_total, currency, created_at, kind, product_snapshot, physical_snapshot, shipping_address, fulfillment_status, shipped_at, cancelled_at, refunded_amount";
const CHECKOUT_COLUMNS = "id, product_id, created_at, kind, expired_at, recovered_at, stripe_session_id";

async function readAll<T>(table: "orders" | "checkouts", columns: string, from: number, to: number, storeId: string) {
  const rows: T[] = [];
  for (let offset = 0; offset < MAX_ROWS; offset += PAGE) {
    const { data, error } = await getSupabase().from(table).select(columns).eq("store_id", storeId)
      .gte("created_at", new Date(from).toISOString()).lt("created_at", new Date(to).toISOString())
      .order("created_at", { ascending: true }).range(offset, offset + PAGE - 1);
    if (error) throw new Error(`Could not load ${table} for analytics`);
    rows.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE) break;
  }
  return { rows, truncated: rows.length >= MAX_ROWS };
}

/** Orders for the period and the one before it (for comparisons), and the period's checkout attempts. */
export async function loadAnalytics(filters: Filters, storeId = STORE_ID) {
  const { start, end, prevStart } = periods(filters);
  const [orders, checkouts] = await Promise.all([
    readAll<AnalyticsOrder>("orders", ORDER_COLUMNS, prevStart, end, storeId),
    readAll<AnalyticsCheckout>("checkouts", CHECKOUT_COLUMNS, start, end, storeId),
  ]);
  const current = orders.rows.filter((o) => Date.parse(o.created_at) >= start);
  const lookups = await sourceLookups(current, storeId).catch(() => undefined);
  return { ...computeAnalytics(orders.rows, checkouts.rows, filters, lookups), truncated: orders.truncated || checkouts.truncated };
}
