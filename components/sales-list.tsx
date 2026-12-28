"use client";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import { formatMoney } from "@/lib/store-config";
import { saleMoment } from "@/lib/sales-shared";
import type { SaleRow } from "@/lib/sales";

export function SaleStateChip({ state }: { state: SaleRow["state"] }) {
  return <span className={`sale-state is-${state.toLowerCase()}`}>{state}</span>;
}
/** When a sale runs, in the time zone it was made in. */
export function saleDates(sale: Pick<SaleRow, "state" | "starts_at" | "ends_at" | "stopped_at" | "time_zone">) {
  const at = (iso: string) => saleMoment(iso, sale.time_zone);
  if (sale.state === "Running") return `Ends ${at(sale.ends_at)}`;
  if (sale.state === "Scheduled") return `Starts ${at(sale.starts_at)}`;
  if (sale.state === "Stopped") return `Stopped ${at(sale.stopped_at ?? sale.ends_at)}`;
  return sale.state === "Ended" ? `Ended ${at(sale.ends_at)}` : `Will end ${at(sale.ends_at)}`;
}

/** Every sale with what it brought in (/admin/discounts). */
export function SalesList({ sales, hasStorefront }: { sales: SaleRow[]; hasStorefront: boolean }) {
  return <section className="workspace-panel">
    <div className="panel-heading"><h2>Your sales <span className="count">{sales.length}</span></h2><span className="muted">Views are pop-up views and link clicks. Each paid order counts once.</span></div>
    {sales.length ? <div className="table-scroll"><table className="sl-table sale-table">
      <thead><tr><th>Sale</th><th>Offer</th><th>Views</th><th>Sign-ups</th><th>Orders</th><th>Revenue</th><th><span className="sl-sr">Actions</span></th></tr></thead>
      <tbody>{sales.map((sale) => <tr key={sale.id}>
        <td><div className="sale-name"><Link href={`/admin/discounts/sale/${sale.id}`}>{sale.name}</Link><SaleStateChip state={sale.state} /></div><small>{sale.storefront} · {saleDates(sale)}{sale.created_by === "assistant" && sale.state === "Draft" ? " · drafted by your assistant" : ""}</small></td>
        <td><strong>{sale.offer}</strong><small>{sale.what.replace(/^./, (letter) => letter.toUpperCase())} · {sale.code}</small></td>
        {sale.state === "Draft" || sale.state === "Scheduled" ? <td colSpan={4}><small>{sale.state === "Draft" ? "Not started yet" : "Results appear once it begins"}</small></td> : <>
          <td><strong>{sale.results.views.toLocaleString("en-US")}</strong></td>
          <td><strong>{sale.results.signups.toLocaleString("en-US")}</strong></td>
          <td><strong>{sale.results.orders}</strong></td>
          <td><strong>{sale.results.currency ? formatMoney(sale.results.revenue, sale.results.currency) : "—"}</strong></td>
        </>}
        <td className="sl-actions"><Link className="button secondary small" href={`/admin/discounts/sale/${sale.id}`}>{sale.state === "Draft" ? "Finish" : "Open"}</Link></td>
      </tr>)}</tbody>
    </table></div>
      : <div className="empty-state"><Sparkles size={28} /><h3>{hasStorefront ? "Run your first sale." : "A sale runs in a storefront."}</h3>
        <p>{hasStorefront ? "Choose the offer and the dates. PodStore drafts the pop-up, countdown, announcement, email and link, all with one code." : "Make a storefront first, then come back to run a sale in it."}</p>
        <Link className="button primary" href={hasStorefront ? "/admin/discounts/sale/new" : "/admin/site"}>{hasStorefront ? "Run a sale" : "Make a storefront"}</Link></div>}
  </section>;
}
