import { requireWorkspace } from "@/lib/workspace";
import { NavSection } from "@/components/admin-nav";
import { SiteBuilder } from "@/components/catalog/site-builder";
import { publicSiteUrl } from "@/lib/site-domains";
import { loadSiteEditor } from "@/lib/store-sites";
import { feedPath } from "@/lib/google-feed";
import { getEnv } from "@/lib/env";
import { storeFontVariables } from "@/app/s/[slug]/fonts";
import "../../../site-builder.css";
import "@/components/catalog/catalog-site.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "Storefront studio" };
export default async function StorefrontEditor({
  params,
  searchParams,
}: {
  params: Promise<{ storefrontId: string }>;
  searchParams: Promise<{ template?: string }>;
}) {
  const { storeId } = await requireWorkspace(),
    { storefrontId } = await params,
    { template } = await searchParams;
  return (
    <div className={storeFontVariables}>
      <NavSection href="/admin/site" />
      <SiteBuilder
        key={storefrontId}
        initial={await loadSiteEditor(storeId, storefrontId)}
        storeId={storeId}
        liveUrl={await publicSiteUrl(storeId, storefrontId)}
        feedUrl={new URL(feedPath({ storefrontId }), getEnv().APP_URL).toString()}
        pickedTemplate={template}
      />
    </div>
  );
}
