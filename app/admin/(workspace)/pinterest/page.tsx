import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { appInstalled } from "@/lib/workspace-apps";
import { pinterestOverview, type PinterestOverview } from "@/lib/pinterest";
import { NavSection } from "@/components/admin-nav";
import { AppNotInstalled } from "@/components/apps-view";
import { PinterestAdmin } from "@/components/pinterest-admin";
import "./pinterest-admin.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pinterest" };

export default async function PinterestPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const heading = (
    <div className="admin-page-heading">
      <div><span className="eyebrow">MARKETING</span><h1>Pinterest</h1><p>Find what people are searching for, turn your products into Pins, and let shoppers buy straight from Pinterest.</p></div>
    </div>
  );
  if (!(await appInstalled(storeId, "pinterest")))
    return <><NavSection href="/admin/apps" />{heading}<AppNotInstalled app="pinterest" /></>;
  const params = await searchParams;
  const flag = typeof params.pinterest === "string" ? params.pinterest : null;
  const message = typeof params.message === "string" ? params.message.slice(0, 160) : "";
  const notice = flag === "connected" ? { kind: "ok" as const, message: "Pinterest is connected." }
    : flag === "declined" ? { kind: "declined" as const, message: "Pinterest wasn't connected: the approval was cancelled." }
    : flag === "error" ? { kind: "error" as const, message: message || "Pinterest couldn't be connected. Please try again." } : null;
  const overview = await pinterestOverview(storeId).catch((error: unknown) => { console.error("Pinterest unavailable", error instanceof Error ? error.message.slice(0, 200) : ""); return null as PinterestOverview | null; });
  // Links from the Research hub: ?tab=pins with a trend keyword or a product to make a Pin for.
  const tab = (["overview", "catalogue", "pins", "settings"] as const).find((t) => t === params.tab) ?? "overview";
  const keyword = typeof params.keyword === "string" ? params.keyword.trim().slice(0, 120) : "";
  const productId = typeof params.product === "string" && /^[\w-]{1,100}$/.test(params.product) ? params.product : "";
  const seed = keyword || productId ? { ...(keyword ? { keyword } : {}), ...(productId ? { productId } : {}) } : null;
  return <><NavSection href="/admin/pinterest" />
    {heading}
    {overview ? <div className="pn-root"><PinterestAdmin initial={overview} notice={notice} initialTab={seed ? "pins" : tab} initialSeed={seed} /></div>
      : <section className="workspace-panel workspace-error" role="alert"><span className="eyebrow">TRY AGAIN SHORTLY</span><h1>Pinterest couldn&apos;t load.</h1><p>Reload the page in a moment.</p></section>}
  </>;
}
