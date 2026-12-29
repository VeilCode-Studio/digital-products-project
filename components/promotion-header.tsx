import Link from "next/link";
import { Plus } from "lucide-react";

export function PromotionHeader({ create, hasStores }: { create?: () => void; hasStores: boolean }) {
  return <>
    <div className="admin-page-heading mk-head">
      <div><h1>Sales and codes</h1><p>Manage promotions across your stores.</p></div>
      {create ? <button className="button primary" onClick={create}><Plus size={18}/>Create code</button>
        : hasStores && <Link className="button primary" href="/admin/discounts/sale/new"><Plus size={18}/>Run a sale</Link>}
    </div>
    <nav className="conn-page-tabs mk-tabs" aria-label="Sales and codes">
      <Link href="/admin/discounts" className={!create ? "is-active" : undefined} aria-current={!create ? "page" : undefined}>Sales</Link>
      <Link href="/admin/discounts?tab=codes" className={create ? "is-active" : undefined} aria-current={create ? "page" : undefined}>Discount codes</Link>
    </nav>
  </>;
}
