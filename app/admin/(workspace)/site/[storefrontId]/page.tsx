import { requireWorkspace } from "@/lib/workspace";
import { NavSection } from "@/components/admin-nav";
import { SiteBuilder } from "@/components/catalog/site-builder";
import { publicSiteUrl } from "@/lib/site-domains";
import { loadSiteEditor } from "@/lib/store-sites";
import { goalFacts } from "@/lib/profit-check";
import { appInstalled } from "@/lib/workspace-apps";
import { cjLookups } from "@/lib/cj-connections";
import { featureEnabled } from "@/lib/platform-features";
import { storeFontVariables } from "@/app/s/[slug]/fonts";
import "../../../site-builder.css";
import "../../../store-editor.css";
import "@/components/catalog/catalog-site.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "Storefront studio" };
export default async function StorefrontEditor({
  params,
  searchParams,
}: {
  params: Promise<{ storefrontId: string }>;
  searchParams: Promise<{ template?: string; step?: string; offer?: string }>;
}) {
  const { storeId } = await requireWorkspace(),
    { storefrontId } = await params,
    { template, step, offer } = await searchParams;
  // Streamed with the page, so the profit beside a free-shipping amount is there at once. Never holds the studio up.
  const profitFacts = appInstalled(storeId, "free_shipping").then((has) => (has ? goalFacts(storeId) : null)).catch((error) => {
    console.error("Profit check unavailable", error instanceof Error ? error.message.slice(0, 200) : "");
    return null;
  });
  return (
    <div className={storeFontVariables}>
      <NavSection href="/admin/site" />
      <SiteBuilder
        key={storefrontId}
        initial={await loadSiteEditor(storeId, storefrontId)}
        storeId={storeId}
        profitFacts={profitFacts}
        liveUrl={await publicSiteUrl(storeId, storefrontId)}
        pickedTemplate={template}
        openStep={step}
        openOffer={typeof offer === "string" ? offer : undefined}
        canFind={(await featureEnabled("research")) && (await cjLookups(storeId))}
      />
    </div>
  );
}
