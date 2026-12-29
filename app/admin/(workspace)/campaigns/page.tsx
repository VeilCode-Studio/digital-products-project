import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { audienceSummary, campaignSending, listCampaigns, type EmailCampaign } from "@/lib/campaigns";
import type { AudienceSummary } from "@/lib/audience-lists";
import { CAMPAIGN_STATES, readView } from "@/lib/record-list";
import { NavSection } from "@/components/admin-nav";
import { CampaignsView, type PickableProduct } from "@/components/campaigns-view";
import { liveProducts } from "@/lib/site-products";

export const dynamic = "force-dynamic";
export const metadata = { title: "Email campaigns" };

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const params = await searchParams;
  const { product: chosen, edit } = params;
  let data: { campaigns: EmailCampaign[]; audience: AudienceSummary; products: PickableProduct[]; sending: { live: boolean; ready: string[] } } | null = null;
  try {
    const [campaigns, audience, live, sending] = await Promise.all([listCampaigns(storeId), audienceSummary(storeId), liveProducts(storeId).catch(() => []), campaignSending(storeId).catch(() => ({ live: false, ready: [] }))]);
    const products = live.map((p) => ({ id: p.id, name: p.name, price: p.price, currency: p.currency, image: p.image, kind: p.kind, brand: p.storefrontId ?? "standalone" }));
    data = { campaigns, audience, products, sending };
  } catch (error) {
    console.error("Email campaigns unavailable", error instanceof Error ? error.message.slice(0, 200) : "");
  }
  return <><NavSection href="/admin/campaigns" />
    <div className="admin-page-heading">
      <div><span className="eyebrow">SELL TO PEOPLE WHO ASKED</span><h1>Email campaigns</h1><p>Write one email and send it to everyone on your list who said yes to hearing from you.</p></div>
    </div>
    {data ? <CampaignsView view={readView(params, CAMPAIGN_STATES, data.audience.brands.map((brand) => brand.id))} key={`${chosen ?? ""}${edit ?? ""}`} editId={typeof edit === "string" ? edit : undefined} initialProduct={typeof chosen === "string" ? chosen : undefined} campaigns={data.campaigns} audience={data.audience} ownerEmail={owner.email ?? null} products={data.products} sending={data.sending} />
      : <section className="workspace-panel workspace-error" role="alert"><span className="eyebrow">TRY AGAIN SHORTLY</span><h1>Email campaigns couldn&apos;t load.</h1><p>Reload the page in a moment.</p></section>}
  </>;
}
