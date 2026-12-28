import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { HttpError } from "@/lib/http";
import { getSale, type SaleDetail } from "@/lib/sales";
import { saleShops } from "@/lib/sale-shops";
import { installedApps } from "@/lib/workspace-apps";
import { NavSection } from "@/components/admin-nav";
import { SaleEditor } from "@/components/sale-editor";
import { storeFontVariables } from "@/app/s/[slug]/fonts";
import "../../sales.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Run a sale" };

export default async function SalePage({ params }: { params: Promise<{ id: string }> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const { id } = await params;
  let sale: SaleDetail | null = null;
  if (id !== "new") {
    try { sale = await getSale(id, storeId); }
    catch (error) { if (error instanceof HttpError && [400, 404].includes(error.status)) notFound(); throw error; }
  }
  const [shops, apps] = await Promise.all([saleShops(storeId), installedApps(storeId)]);
  return <><NavSection href="/admin/discounts" />
    <Link className="sale-back" href="/admin/discounts"><ArrowLeft size={16} aria-hidden="true" />Sales and codes</Link>
    {shops.length ? <SaleEditor key={sale?.id ?? "new"} initial={sale} shops={shops} apps={{ popup: apps.includes("popups"), countdown: apps.includes("countdown") }} fontClass={storeFontVariables} />
      : <section className="workspace-panel"><div className="empty-state"><h3>A sale runs in a storefront.</h3><p>Make a storefront first, then come back to run a sale in it.</p><Link className="button primary" href="/admin/site">Make a storefront</Link></div></section>}
  </>;
}
