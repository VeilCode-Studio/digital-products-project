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

    {sales ? <SalesList sales={sales} stores={shops.map(({ id, name }) => ({ id, name }))} view={view} />
      : codes ? <DiscountCodes codes={codes} shops={shops} thankYouCodeId={thankYouCodeId} view={view} />
      : <section className="workspace-panel workspace-error" role="alert"><span className="eyebrow">TRY AGAIN SHORTLY</span><h1>{tab === "codes" ? "Discount codes" : "Sales"} couldn&apos;t load.</h1><p>Reload the page in a moment.</p></section>}
  </>;
}
