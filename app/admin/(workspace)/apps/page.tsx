import { requireWorkspace } from "@/lib/workspace";
import { installedApps } from "@/lib/workspace-apps";
import { NavSection } from "@/components/admin-nav";
import { AppsView } from "@/components/apps-view";
import type { AppKey } from "@/lib/apps";

export const dynamic = "force-dynamic";
export const metadata = { title: "Apps" };

export default async function AppsPage() {
  const { storeId } = await requireWorkspace();
  let installed: AppKey[] | null = null;
  try { installed = await installedApps(storeId); }
  catch (error) { console.error("Apps unavailable", error instanceof Error ? error.message.slice(0, 200) : ""); }
  return <><NavSection href="/admin/apps" />
    <div className="admin-page-heading">
      <div><span className="eyebrow">ADD WHAT YOUR STORE NEEDS</span><h1>Apps</h1><p>Install extra features for your store. Each one adds its own page or storefront piece, and you can remove it any time.</p></div>
    </div>
    {installed ? <AppsView installed={installed} />
      : <section className="workspace-panel workspace-error" role="alert"><span className="eyebrow">TRY AGAIN SHORTLY</span><h1>Apps couldn&apos;t load.</h1><p>Reload the page in a moment.</p></section>}
  </>;
}
