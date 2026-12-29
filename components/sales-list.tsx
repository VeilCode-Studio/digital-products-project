"use client";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import { RecordList, StateChip } from "@/components/record-list";
import { formatMoney } from "@/lib/store-config";
import { saleMoment } from "@/lib/sales-shared";
import type { SaleRow } from "@/lib/sales";
import { SALE_STATES, type RecordFacts, type RecordView } from "@/lib/record-list";

/** A sale that reached its end reads as "Expired", like its code does. */
const label = (state: SaleRow["state"]) => state === "Ended" ? "Expired" : state;

export function SaleStateChip({ state }: { state: SaleRow["state"] }) {
  return <StateChip state={label(state)} />;
}
/** When a sale runs, in the time zone it was made in. */
export function saleDates(sale: Pick<SaleRow, "state" | "starts_at" | "ends_at" | "stopped_at" | "time_zone">) {
  const at = (iso: string) => saleMoment(iso, sale.time_zone);
  if (sale.state === "Running") return `Ends ${at(sale.ends_at)}`;
  if (sale.state === "Scheduled") return `Starts ${at(sale.starts_at)}`;
  if (sale.state === "Stopped") return `Stopped ${at(sale.stopped_at ?? sale.ends_at)}`;
  return sale.state === "Ended" ? `Ended ${at(sale.ends_at)}` : `Will end ${at(sale.ends_at)}`;
}

const facts = (sale: SaleRow): RecordFacts => ({
  state: label(sale.state), name: sale.name, text: [sale.code, sale.storefront, sale.offer, sale.what], storefrontId: sale.storefront_id, createdAt: sale.created_at,
  endsAt: sale.stopped_at ?? sale.ends_at, orders: sale.results.orders, revenue: sale.results.revenue, currency: sale.results.currency,
});

/** Every sale with what it brought in (/admin/discounts). */
export function SalesList({ sales, stores, view }: { sales: SaleRow[]; stores: { id: string; name: string }[]; view: RecordView }) {
  const hasStorefront = stores.length > 0;
  return <section className="workspace-panel">
    <div className="panel-heading"><h2>Your sales <span className="count">{sales.length}</span></h2><span className="muted">Views are pop-up views and link clicks. Each paid order counts once.</span></div>
    {sales.length ? <RecordList rows={sales} facts={facts} states={SALE_STATES} always={["Running", "Stopped", "Expired"]} stores={stores} initial={view} noun={{ one: "sale", many: "sales" }} searchLabel="Search by name, code or storefront">
      {(rows) => <div className="table-scroll"><table className="sl-table rl-table">
        <thead><tr><th>Sale</th><th>Status</th><th>Offer</th><th>Dates</th><th className="is-number">Views</th><th className="is-number">Orders</th><th className="is-number">Revenue</th><th><span className="sl-sr">Actions</span></th></tr></thead>
        <tbody>{rows.map((sale) => { const quiet = sale.state === "Draft" || sale.state === "Scheduled"; return <tr key={sale.id}>
          <td><Link className="rl-name" href={`/admin/discounts/sale/${sale.id}`}>{sale.name}</Link><small>{sale.storefront}{sale.created_by === "assistant" && sale.state === "Draft" ? " · drafted by your assistant" : ""}</small></td>
          <td className="is-state"><SaleStateChip state={sale.state} /></td>
          <td className="is-wide" data-label="Offer"><strong>{sale.offer}</strong><small>{sale.what.replace(/^./, (letter) => letter.toUpperCase())} · {sale.code}</small></td>
          <td className="is-wide" data-label="Dates">{saleDates(sale)}</td>
          <td className="is-number" data-label="Views"><strong>{quiet ? "—" : sale.results.views.toLocaleString("en-US")}</strong>{sale.results.signups > 0 && <small>{sale.results.signups.toLocaleString("en-US")} {sale.results.signups === 1 ? "sign-up" : "sign-ups"}</small>}</td>
          <td className="is-number" data-label="Orders"><strong>{quiet ? "—" : sale.results.orders.toLocaleString("en-US")}</strong></td>
          <td className="is-number" data-label="Revenue"><strong>{!quiet && sale.results.currency ? formatMoney(sale.results.revenue, sale.results.currency) : "—"}</strong></td>
          <td className="sl-actions"><Link className="button secondary small" href={`/admin/discounts/sale/${sale.id}`} aria-label={`${sale.state === "Draft" ? "Finish" : "Open"} ${sale.name}`}>{sale.state === "Draft" ? "Finish" : "Open"}</Link></td>
        </tr>; })}</tbody>
      </table></div>}
    </RecordList>
      : <div className="empty-state"><Sparkles size={28} /><h3>{hasStorefront ? "Run your first sale." : "A sale runs in a storefront."}</h3>
        <p>{hasStorefront ? "Choose the offer and the dates. PodStore drafts the pop-up, countdown, announcement, email and link, all with one code." : "Make a storefront first, then come back to run a sale in it."}</p>
        <Link className="button primary" href={hasStorefront ? "/admin/discounts/sale/new" : "/admin/site"}>{hasStorefront ? "Run a sale" : "Make a storefront"}</Link></div>}
  </section>;
}
