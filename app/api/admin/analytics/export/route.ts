import { requireRecoveryWorkspace } from "@/lib/workspace";
import { apiError } from "@/lib/http";
import { csvCell } from "@/lib/csv";
import { parseFilters } from "@/lib/analytics";
import { loadAnalytics, loadVisits, namedStorefronts } from "@/lib/analytics-data";
import { SALE_SOURCE_LABELS, type SaleSource } from "@/lib/arrival";
import { listProducts } from "@/lib/catalog";
import type { PathCounts } from "@/lib/visit-path";

export const runtime = "nodejs";
/** The analytics report as a spreadsheet: the trend, the top products and visits to sales, for the same filters. */
export async function GET(req: Request) {
  try {
    const { storeId } = await requireRecoveryWorkspace();
    const filters = parseFilters(Object.fromEntries(new URL(req.url).searchParams));
    const [data, visits, products, storefronts] = await Promise.all([loadAnalytics(filters, storeId), loadVisits(filters, storeId), listProducts(false, undefined, storeId), namedStorefronts(storeId)]);
    const productNames = new Map(products.map((product) => [product.id, product.name]));
    const placeNames = new Map([[storeId, "Outside a storefront"], ...storefronts.map((storefront) => [storefront.id, storefront.name] as [string, string])]);
    const one = filters.product !== "all";
    const steps = (row: PathCounts, visitsKnown = !one) => [visitsKnown ? row.visits : "", row.viewed, row.added, row.checkouts, row.paid];
    const major = (amount: number) => (amount / 100).toFixed(2);
    const rows: (string | number)[][] = [
      [`PodStore analytics ${filters.from} to ${filters.to}`, `Type: ${filters.kind}`, `Currency: ${data.currency.toUpperCase()}`], [],
      [`Period (${data.granularity})`, "Revenue", "Orders", "Previous revenue", "Previous orders"],
      ...data.trend.map((point) => [point.key, major(point.revenue), point.orders, major(point.previousRevenue), point.previousOrders]), [],
      ["Product", "Type", "Orders", "Items", "Revenue", "Share"],
      ...data.products.map((product) => [product.name, product.kind, product.orders, product.units, major(product.revenue), `${(product.share * 100).toFixed(1)}%`]), [],
      ...(visits.unavailable ? [["Visits to sales", "Not available right now"]] : visits.codeSource ? [["Visits to sales", "This source is only known at checkout, so it has no visits"]] : [
        ["Visits to sales", "Visits", "Looked at a product", "Added to bag or Buy now", "Started checkout", "Paid"],
        ["Total", ...steps(visits.total)],
        ...visits.sources.map((row) => [`Source: ${SALE_SOURCE_LABELS[row.key as SaleSource] ?? row.key}`, ...steps(row)]),
        ...visits.places.map((row) => [`Store: ${placeNames.get(row.key) ?? "Removed storefront"}`, ...steps(row)]),
        ...visits.products.map((row) => [`Product: ${productNames.get(row.key) ?? "Removed product"}`, ...steps(row, false)]),
        ["UK and EU arrivals not counted (hadn't agreed)", visits.notAsked],
        ["Visits counted since", visits.since ?? "No visits yet"],
      ]),
    ];
    return new Response("﻿" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n"), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="podstore-analytics-${filters.from}-to-${filters.to}.csv"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) { return apiError(error); }
}
