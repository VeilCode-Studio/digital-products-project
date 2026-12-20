import "server-only";
import { getSupabase } from "./supabase";
import { placeName, thresholdState, usThreshold, type LocationSales, type TaxRegistration } from "./tax-shared";

// Tax by place from the workspace's own orders: what was collected (for filing) and how sales compare with
// each place's registration threshold. Orders before buyer locations were recorded fall back to the
// shipping address, which only physical orders have.

type OrderRow = {
  created_at: string; amount_total: number | null; tax_amount: number | null; refunded_amount: number | null; currency: string | null;
  buyer_country: string | null; buyer_region: string | null; shipping_address: { country?: string | null; state?: string | null } | null;
};
const BATCH = 1000;

async function ordersSince(storeId: string, since: string, until?: string) {
  const rows: OrderRow[] = [];
  for (let offset = 0; ; offset += BATCH) {
    let query = getSupabase().from("orders")
      .select("created_at,amount_total,tax_amount,refunded_amount,currency,buyer_country,buyer_region,shipping_address")
      .eq("store_id", storeId).gte("created_at", since);
    if (until) query = query.lt("created_at", until);
    const { data, error } = await query.order("created_at", { ascending: false }).range(offset, offset + BATCH - 1);
    if (error) throw new Error("Could not load orders for tax");
    rows.push(...(data as unknown as OrderRow[]));
    if ((data ?? []).length < BATCH || rows.length >= 100_000) return rows;
  }
}

function where(order: OrderRow) {
  const country = (order.buyer_country ?? order.shipping_address?.country ?? "").toUpperCase() || null;
  const region = (order.buyer_region ?? (country === "US" ? order.shipping_address?.state : null) ?? "").toUpperCase() || null;
  return { country, region: country === "US" ? region : null };
}
const net = (o: OrderRow) => Math.max(0, (o.amount_total ?? 0) - (o.refunded_amount ?? 0) - (o.tax_amount ?? 0));

export type TaxActivity = { locations: LocationSales[]; unknownOrders: number; otherCurrencyOrders: number; since: string };

/** Sales by place over the last 12 months, before tax and refunds, against thresholds; biggest first. */
export async function taxActivity(storeId: string, registrations: TaxRegistration[], now = Date.now()): Promise<TaxActivity> {
  const since = new Date(now - 365 * 86_400_000).toISOString();
  const orders = await ordersSince(storeId, since);
  const places = new Map<string, LocationSales>();
  let unknownOrders = 0, otherCurrencyOrders = 0;
  const active = registrations.filter((r) => r.status === "active");
  for (const order of orders) {
    const { country, region } = where(order);
    if (!country) { unknownOrders++; continue; }
    if ((order.currency ?? "usd").toLowerCase() !== "usd") { otherCurrencyOrders++; continue; }
    const key = `${country}:${region ?? ""}`;
    let place = places.get(key);
    if (!place) {
      const registered = active.some((r) => r.country === country && (r.region ?? null) === region)
        // An EU One Stop Shop registration covers sales to every EU country.
        || (active.some((r) => r.label.includes("One Stop Shop")) && isEu(country));
      const threshold = country === "US" && region ? usThreshold(region) : null;
      place = { country, region, name: placeName(country, region), orders: 0, sales: 0, tax: 0, threshold, registered, state: "none" };
      places.set(key, place);
    }
    place.orders++;
    place.sales += net(order);
    place.tax += order.tax_amount ?? 0;
  }
  const locations = [...places.values()].map((p) => ({ ...p, state: thresholdState(p.sales, p.threshold, p.registered) }));
  const rank = { over: 0, near: 1, registered: 2, watch: 3, none: 4 } as const;
  locations.sort((a, b) => rank[a.state] - rank[b.state] || b.sales - a.sales);
  return { locations, unknownOrders, otherCurrencyOrders, since };
}
const EU = new Set("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE".split(" "));
const isEu = (country: string) => EU.has(country);

export type TaxReportRow = { month: string; country: string | null; region: string | null; place: string; currency: string; orders: number; sales: number; refunds: number; tax: number };

/** Tax collected by month and place, for filing: `from` and `to` are months like 2026-10 (inclusive). */
export async function taxReport(storeId: string, from: string, to: string): Promise<TaxReportRow[]> {
  const start = `${from}-01T00:00:00Z`;
  const [y, m] = to.split("-").map(Number);
  const end = new Date(Date.UTC(y, m, 1)).toISOString();
  const orders = await ordersSince(storeId, start, end);
  const rows = new Map<string, TaxReportRow>();
  for (const order of orders) {
    const { country, region } = where(order);
    const month = order.created_at.slice(0, 7);
    const currency = (order.currency ?? "usd").toUpperCase();
    const key = `${month}|${country}|${region}|${currency}`;
    const row = rows.get(key) ?? { month, country, region, place: country ? placeName(country, region) : "Not recorded", currency, orders: 0, sales: 0, refunds: 0, tax: 0 };
    row.orders++;
    row.sales += Math.max(0, (order.amount_total ?? 0) - (order.tax_amount ?? 0));
    row.refunds += order.refunded_amount ?? 0;
    row.tax += order.tax_amount ?? 0;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => b.month.localeCompare(a.month) || b.tax - a.tax || a.place.localeCompare(b.place));
}

/** A month like 2026-10, or null. */
export const monthParam = (value: unknown) => (typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : null);

export function reportCsv(rows: TaxReportRow[]) {
  const cell = (v: string | number) => {
    const raw = String(v);
    // A leading = + - @ would run as a formula in a spreadsheet; numbers are written without one.
    const t = typeof v === "string" && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const money = (cents: number) => (cents / 100).toFixed(2);
  const lines = [["Month", "Country", "State/region", "Place", "Currency", "Orders", "Sales before tax", "Refunded", "Tax collected"]]
    .concat(rows.map((r) => [r.month, r.country ?? "", r.region ?? "", r.place, r.currency, String(r.orders), money(r.sales), money(r.refunds), money(r.tax)]));
  return lines.map((line) => line.map(cell).join(",")).join("\r\n") + "\r\n";
}
