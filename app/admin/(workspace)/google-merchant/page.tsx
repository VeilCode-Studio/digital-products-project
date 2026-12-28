import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { appInstalled } from "@/lib/workspace-apps";
import { googleMerchantOverview } from "@/lib/google-merchant";
import { googleListings } from "@/lib/google-listings";
import { NavSection } from "@/components/admin-nav";
import { AppNotInstalled } from "@/components/apps-view";
import { GoogleMerchantAdmin } from "@/components/google/merchant-admin";
import "./google-merchant.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Google Merchant Center" };

export default async function GoogleMerchantPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const heading = (
    <div className="admin-page-heading">
      <div><span className="eyebrow">MARKETING</span><h1>Google Merchant Center</h1><p>List your products on Google, keep them up to date every day and see what Google approves.</p></div>
    </div>
  );
  if (!(await appInstalled(storeId, "google_merchant")))
    return <><NavSection href="/admin/apps" />{heading}<AppNotInstalled app="google_merchant" /></>;
  const params = await searchParams;
  const flag = typeof params.google === "string" ? params.google : null;
  const message = typeof params.message === "string" ? params.message.slice(0, 200) : "";
  const notice = flag === "connected" ? { ok: true, message: "Google is connected." }
    : flag === "declined" ? { ok: false, message: "Google wasn't connected: the approval was cancelled." }
    : flag === "error" ? { ok: false, message: message || "Google couldn't be connected. Please try again." } : null;
  const failed = (what: string) => (error: unknown) => { console.error(`${what} unavailable`, error instanceof Error ? error.message.slice(0, 200) : ""); return null; };
  const [overview, listings] = await Promise.all([
    googleMerchantOverview(storeId, owner.id).catch(failed("Google Merchant")),
    googleListings(storeId).catch(failed("Google product check")),
  ]);
  const chosen = listings?.find((row) => row.id === params.product);
  return <><NavSection href="/admin/google-merchant" />
    {heading}
    {overview ? <GoogleMerchantAdmin initial={overview} initialListings={listings} notice={notice} shop={typeof params.shop === "string" ? params.shop : undefined} find={chosen?.name} initialTab={params.tab === "products" ? "products" : "connection"} />
      : <section className="workspace-panel workspace-error" role="alert"><span className="eyebrow">TRY AGAIN SHORTLY</span><h1>Google Merchant Center couldn&apos;t load.</h1><p>Reload the page in a moment.</p></section>}
  </>;
}
