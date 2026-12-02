import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { listProducts } from "@/lib/catalog";
import { listStorefronts } from "@/lib/storefronts";
import { listAffiliates, type AffiliateRow } from "@/lib/affiliates";
import { getEnv } from "@/lib/env";
import { NavSection } from "@/components/admin-nav";
import { AffiliatesView } from "@/components/affiliates-view";
import { AppNotInstalled } from "@/components/apps-view";
import { appInstalled } from "@/lib/workspace-apps";

export const dynamic = "force-dynamic";
export const metadata = { title: "Affiliates" };

export default async function AffiliatesPage() {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  if (!(await appInstalled(storeId, "affiliates")))
    return <><NavSection href="/admin/apps" /><div className="admin-page-heading"><div><span className="eyebrow">APPS</span><h1>Affiliates</h1></div></div><AppNotInstalled app="affiliates" /></>;
  let affiliates: AffiliateRow[] | null = null;
  try { affiliates = await listAffiliates(storeId); }
  catch (error) { console.error("Affiliates unavailable", error instanceof Error ? error.message.slice(0, 200) : ""); }
  const [products, storefronts] = await Promise.all([
    listProducts(false, undefined, storeId).catch(() => []),
    listStorefronts(storeId).catch(() => []),
  ]);
  const destinations = [
    { value: "home", label: "Your store's home page" },
    ...storefronts.flatMap((row) => {
      const site = row.site_published ?? row.site_draft;
      return site ? [{ value: `storefront:${row.id}`, label: `Storefront: ${site.name}` }] : [];
    }),
    ...products.filter((p) => p.status === "published").map((p) => ({ value: `product:${p.id}`, label: `Product: ${p.name}` })),
  ];
  return <><NavSection href="/admin/affiliates" />
    <div className="admin-page-heading">
      <div><span className="eyebrow">CREATORS WHO SELL FOR YOU</span><h1>Affiliates</h1><p>Give each creator their own link and a commission. See the visits and sales they bring, and what you owe them.</p></div>
    </div>
    {affiliates ? <AffiliatesView affiliates={affiliates} destinations={destinations} linkBase={`${getEnv().APP_URL.replace(/\/$/, "")}/via/`} />
      : <section className="workspace-panel workspace-error" role="alert"><span className="eyebrow">TRY AGAIN SHORTLY</span><h1>Affiliates couldn&apos;t load.</h1><p>Reload the page in a moment.</p></section>}
  </>;
}
