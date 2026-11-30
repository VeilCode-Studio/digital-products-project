import { requireWorkspace } from "@/lib/workspace";
import { NavSection } from "@/components/admin-nav";
import { SiteBuilder } from "@/components/catalog/site-builder";
import { publicSiteUrl } from "@/lib/site-domains";
import { loadSiteEditor } from "@/lib/store-sites";
import { storeFontVariables } from "@/app/s/[slug]/fonts";
import "../../site-builder.css";
import "@/components/catalog/catalog-site.css";
export const metadata = { title: "Storefront studio" };
export const dynamic = "force-dynamic";
export default async function SiteEditor() {
  const { storeId } = await requireWorkspace();
  return (
    <div className={storeFontVariables}>
      <NavSection href="/admin/site" />
      <SiteBuilder initial={await loadSiteEditor(storeId)} storeId={storeId} liveUrl={await publicSiteUrl(storeId)} />
    </div>
  );
}
