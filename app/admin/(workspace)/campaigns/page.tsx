import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { audienceSize, listCampaigns, type EmailCampaign } from "@/lib/campaigns";
import { NavSection } from "@/components/admin-nav";
import { CampaignsView } from "@/components/campaigns-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Email campaigns" };

export default async function CampaignsPage() {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  let data: { campaigns: EmailCampaign[]; audience: number } | null = null;
  try {
    const [campaigns, audience] = await Promise.all([listCampaigns(storeId), audienceSize(storeId)]);
    data = { campaigns, audience };
  } catch (error) {
    console.error("Email campaigns unavailable", error instanceof Error ? error.message.slice(0, 200) : "");
  }
  return <><NavSection href="/admin/campaigns" />
    <div className="admin-page-heading">
      <div><span className="eyebrow">SELL TO PEOPLE WHO ASKED</span><h1>Email campaigns</h1><p>Write one email and send it to everyone on your list who said yes to hearing from you.</p></div>
    </div>
    {data ? <CampaignsView campaigns={data.campaigns} audience={data.audience} ownerEmail={owner.email ?? null} />
      : <section className="workspace-panel workspace-error" role="alert"><span className="eyebrow">TRY AGAIN SHORTLY</span><h1>Email campaigns couldn&apos;t load.</h1><p>Reload the page in a moment.</p></section>}
  </>;
}
