import { workspaceForUser } from "@/lib/workspace";
import { Download } from "lucide-react";
import { ownerPage } from "@/lib/auth";
import { listProducts } from "@/lib/catalog";
import { parseFilters } from "@/lib/analytics";
import { loadAnalytics, loadVisits, namedStorefronts } from "@/lib/analytics-data";
import { NavSection } from "@/components/admin-nav";
import { AnalyticsFrame } from "@/components/analytics/analytics-filters";
import { AnalyticsReport } from "@/components/analytics/analytics-report";

export const dynamic = "force-dynamic";
export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const filters = parseFilters(await searchParams);
  const [data, visits, products, storefronts] = await Promise.all([loadAnalytics(filters, storeId), loadVisits(filters, storeId), listProducts(false, undefined, storeId), namedStorefronts(storeId)]);
  const outside = storefronts.length ? "Outside your storefronts" : "Your store";
  // Only the products of the chosen store, so the two filters can't rule each other out.
  const listed = products.filter((product) => filters.store === "all" || (product.storefront_id ?? "outside") === filters.store);
  const names = {
    products: Object.fromEntries(products.map((product) => [product.id, { name: product.name }])),
    places: { [storeId]: outside, ...Object.fromEntries(storefronts.map((storefront) => [storefront.id, storefront.name])) },
  };
  const exportQuery = new URLSearchParams({ range: filters.range, from: filters.from, to: filters.to, kind: filters.kind, product: filters.product, store: filters.store, source: filters.source });
  return <><NavSection href="/admin/analytics" />
    <div className="admin-page-heading">
      <div><span className="eyebrow">HOW THE STORE IS DOING</span><h1>Analytics</h1><p>Visits, sales over time, what sells, and where shoppers drop off.</p></div>
      <div className="admin-heading-actions"><a href={`/api/admin/analytics/export?${exportQuery}`} className="button secondary an-export"><Download size={16} /> Export CSV</a></div>
    </div>
    <AnalyticsFrame filters={filters} products={listed.map((product) => ({ id: product.id, name: product.name }))} stores={[...storefronts, { id: "outside", name: outside }]}>
      <AnalyticsReport data={data} visits={visits} filters={filters} names={names} />
    </AnalyticsFrame>
  </>;
}
