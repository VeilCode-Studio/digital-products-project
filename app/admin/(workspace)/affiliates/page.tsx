import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { listAffiliates, type AffiliateRow } from "@/lib/affiliates";
import { linkChoices } from "@/lib/link-destinations";
import { targetValue, type LinkChoice } from "@/lib/link-choices";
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
  // A creator's link opens a storefront, a collection or a product; the addresses are the store's own when it has a domain.
  const platform = getEnv().APP_URL.replace(/\/$/, "");
  const choices = (await linkChoices(storeId, platform).catch((): LinkChoice[] => [])).filter((choice) => choice.group !== "Sales");
  const links = Object.fromEntries((affiliates ?? []).map((entry) => {
    const choice = choices.find((item) => item.value === targetValue(entry)) ?? choices.find((item) => item.value === `storefront:${entry.storefront_id}`) ?? choices.find((item) => item.value === "home");
    return [entry.id, `${choice?.base ?? platform}/via/${entry.code}`];
  }));
  return <><NavSection href="/admin/affiliates" />
    <div className="admin-page-heading">
      <div><span className="eyebrow">CREATORS WHO SELL FOR YOU</span><h1>Affiliates</h1><p>Give each creator their own link and a commission. See the visits and sales they bring, and what you owe them.</p></div>
    </div>
    {affiliates ? <AffiliatesView affiliates={affiliates} choices={choices} links={links} />
      : <section className="workspace-panel workspace-error" role="alert"><span className="eyebrow">TRY AGAIN SHORTLY</span><h1>Affiliates couldn&apos;t load.</h1><p>Reload the page in a moment.</p></section>}
  </>;
}
