import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { listStorefronts } from "@/lib/storefronts";
import { appInstalled } from "@/lib/workspace-apps";
import { printfulOverview, type PrintfulOverview } from "@/lib/printful";
import { NavSection } from "@/components/admin-nav";
import { AppNotInstalled } from "@/components/apps-view";
import { PrintfulAdmin } from "@/components/printful-admin";
import { printfulCategoryFor } from "@/lib/pinterest";
import "./printful-admin.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Printful" };

export default async function PrintfulPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const heading = (
    <div className="admin-page-heading">
      <div><span className="eyebrow">PRINT ON DEMAND</span><h1>Printful</h1><p>Put your designs on tees, hoodies, mugs and more. Printful prints and ships each order, and tracking goes to your customer.</p></div>
    </div>
  );
  if (!(await appInstalled(storeId, "printful")))
    return <><NavSection href="/admin/apps" />{heading}<AppNotInstalled app="printful" /></>;
  const params = await searchParams;
  const flag = typeof params.printful === "string" ? params.printful : null;
  const message = typeof params.message === "string" ? params.message.slice(0, 160) : "";
  const notice = flag === "connected" ? { kind: "ok" as const, message: "Printful is connected." }
    : flag === "declined" ? { kind: "declined" as const, message: "Printful wasn't connected: the approval was cancelled." }
    : flag === "error" ? { kind: "error" as const, message: message || "Printful couldn't be connected. Please try again." } : null;
  let overview: PrintfulOverview | null = null;
  try { overview = await printfulOverview(storeId); }
  catch (error) { console.error("Printful unavailable", error instanceof Error ? error.message.slice(0, 200) : ""); }
  const storefronts = (await listStorefronts(storeId).catch(() => [])).flatMap((row) => {
    const site = row.site_published ?? row.site_draft;
    return site ? [{ id: row.id, name: site.name }] : [];
  });
  const int = (value: unknown) => (typeof value === "string" && /^\d{1,9}$/.test(value) ? Number(value) : null);
  // ?type= comes from Research ("Make it"): open the builder on that product type's Printful category.
  const typeKey = typeof params.type === "string" && /^[a-z-]{2,30}$/.test(params.type) ? params.type : null;
  const typeCategory = typeKey && overview && int(params.category) === null ? (await printfulCategoryFor(storeId, typeKey).catch(() => null))?.id ?? null : null;
  const category = int(params.category) ?? typeCategory;
  const start = category !== null || int(params.product) !== null ? { category, product: int(params.product) } : null;
  return <><NavSection href="/admin/printful" />
    {heading}
    {overview ? <div className="pf-root"><PrintfulAdmin initial={overview} notice={notice} storefronts={storefronts} start={start} /></div>
      : <section className="workspace-panel workspace-error" role="alert"><span className="eyebrow">TRY AGAIN SHORTLY</span><h1>Printful couldn&apos;t load.</h1><p>Reload the page in a moment.</p></section>}
  </>;
}
