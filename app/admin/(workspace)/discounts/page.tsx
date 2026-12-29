import Link from "next/link";
import { Plus } from "lucide-react";
import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { getStore } from "@/lib/catalog";
import { listDiscountCodes, type DiscountCodeRow } from "@/lib/discount-codes";
import { listSales, type SaleRow } from "@/lib/sales";
import { saleShops, type SaleShop } from "@/lib/sale-shops";
import { CODE_STATES, readView, SALE_STATES } from "@/lib/record-list";
import { NavSection } from "@/components/admin-nav";
import { DiscountCodes } from "@/components/discount-codes";
import { SalesList } from "@/components/sales-list";
import "../../connections.css";
import "./sales.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sales and codes" };

export default async function DiscountsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const params = await searchParams;
  const tab = params.tab === "codes" ? "codes" : "sales";
  let codes: DiscountCodeRow[] | null = null, sales: SaleRow[] | null = null, shops: SaleShop[] = [], thankYouCodeId: string | null = null;
  try {
    if (tab === "codes") {
      const [rows, found, store] = await Promise.all([listDiscountCodes(storeId), saleShops(storeId), getStore(storeId)]);
      codes = rows; shops = found; thankYouCodeId = store.thank_you_code_id ?? null;
    } else [sales, shops] = await Promise.all([listSales(storeId), saleShops(storeId)]);
  } catch (error) { console.error("Sales and codes unavailable", error instanceof Error ? error.message.slice(0, 200) : ""); }
  const view = readView(params, tab === "codes" ? CODE_STATES : SALE_STATES, shops.map((shop) => shop.id));
  return <><NavSection href="/admin/discounts" />
    <div className="admin-page-heading">
      <div><span className="eyebrow">A REASON TO BUY TODAY</span><h1>Sales and codes</h1><p>Set a sale up once and it starts and stops everywhere together. Or make a code on its own for a video.</p></div>
      {shops.length > 0 && <Link className="button primary" href="/admin/discounts/sale/new"><Plus size={16} />Run a sale</Link>}
    </div>
    <nav className="conn-page-tabs" aria-label="Sales and codes">
      <Link href="/admin/discounts" className={tab === "sales" ? "is-active" : undefined} aria-current={tab === "sales" ? "page" : undefined}>Sales</Link>
      <Link href="/admin/discounts?tab=codes" className={tab === "codes" ? "is-active" : undefined} aria-current={tab === "codes" ? "page" : undefined}>Discount codes</Link>
    </nav>
    {sales ? <SalesList sales={sales} stores={shops.map(({ id, name }) => ({ id, name }))} view={view} />
      : codes ? <DiscountCodes codes={codes} shops={shops} thankYouCodeId={thankYouCodeId} view={view} />
      : <section className="workspace-panel workspace-error" role="alert"><span className="eyebrow">TRY AGAIN SHORTLY</span><h1>{tab === "codes" ? "Discount codes" : "Sales"} couldn&apos;t load.</h1><p>Reload the page in a moment.</p></section>}
  </>;
}
