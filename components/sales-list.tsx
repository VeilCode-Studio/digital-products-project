"use client";
import Link from "next/link";
import { PromotionHeader } from "./promotion-header";
import { MoreActions, copyText } from "./marketing-actions";
import { Calendar, Copy, Info, Sparkles } from "lucide-react";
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
  const zones = new Set(sales.map(sale => sale.time_zone));
  const ended = sales.every(s => s.state === "Ended" || s.state === "Stopped");
  return <><PromotionHeader hasStores={hasStorefront}/>
  <section className="workspace-panel mk-panel">
    {sales.length ? <RecordList rows={sales} facts={facts} states={SALE_STATES} always={["Running", "Stopped", "Expired"]} stores={stores} initial={view} noun={{ one: "sale", many: "sales" }} searchLabel="Search sales, codes or stores" beforeTable={<div className="mk-zone">Times shown in {zones.size === 1 ? sales[0].time_zone : "each sale’s local time zone"}</div>}>
      {(rows) => <><div className="table-scroll"><table className="sl-table rl-table">
        <thead><tr><th>Sale</th><th>Store</th><th>Offer</th><th>Status</th><th>{ended ? "Ended" : "Timing"}</th><th>Engagement</th><th>Orders</th><th>Revenue</th><th>Action</th></tr></thead>
        <tbody>{rows.map(sale => {
          const quiet = sale.state === "Draft" || sale.state === "Scheduled";
          const href = "/admin/discounts/sale/" + sale.id;
          const [timing, time] = saleDates(sale).split(" at ");
          const instant = sale.state === "Stopped" ? sale.stopped_at ?? sale.ends_at : sale.ends_at;
          const date = ended ? new Date(instant).toLocaleDateString("en-GB", {
            day: "numeric", month: "short", year: "numeric", timeZone: sale.time_zone,
          }) : timing;
          return <tr key={sale.id}>
            <td><Link className="rl-name" href={href}>{sale.name}</Link>
              <small><button className="sl-copy" onClick={() => copyText(sale.code)} aria-label={`Copy code ${sale.code}`}>Code: {sale.code}<Copy size={14}/></button></small>
              {sale.created_by === "assistant" && sale.state === "Draft" && <small>Drafted by your assistant</small>}
            </td>
            <td data-label="Store">{sale.storefront}</td>
            <td data-label="Offer"><strong>{sale.offer}</strong><small>{sale.what === "everything" ? "All products" : sale.what}</small></td>
            <td className="is-state"><SaleStateChip state={sale.state}/></td>
            <td data-label="Timing">{date}<small>{time}</small></td>
            <td data-label="Engagement">{quiet ? "—" : `${sale.results.views} ${sale.results.views === 1 ? "event" : "events"}`}{sale.results.signups > 0 && <small>{sale.results.signups} sign-ups</small>}</td>
            <td data-label="Orders">{quiet ? "—" : sale.results.orders}</td>
            <td data-label="Revenue">{!quiet && sale.results.currency ? formatMoney(sale.results.revenue, sale.results.currency) : "—"}</td>
            <td className="sl-actions"><Link className="button secondary small" href={href}>{sale.state === "Draft" ? "Finish draft" : "View details"}</Link>
              <MoreActions name={sale.name} items={{"Copy code": () => copyText(sale.code), "Copy details link": () => copyText(location.origin + href)}}/>
            </td>
          </tr>;
        })}</tbody>
      </table></div>
      <div className="mk-notes"><span><Info size={16}/>Engagement counts pop-up impressions and link clicks, not unique visitors.</span><span><Info size={16}/>Revenue is paid order value after refunds.</span></div></>}
    </RecordList>
      : <div className="empty-state"><Sparkles size={28} /><h3>{hasStorefront ? "Run your first sale." : "A sale runs in a storefront."}</h3>
        <p>{hasStorefront ? "Choose the offer and the dates. PodStore drafts the pop-up, countdown, announcement, email and link, all with one code." : "Make a storefront first, then come back to run a sale in it."}</p>
        <Link className="button primary" href={hasStorefront ? "/admin/discounts/sale/new" : "/admin/site"}>{hasStorefront ? "Run a sale" : "Make a storefront"}</Link></div>}
  </section>
  {!!sales.length && hasStorefront && !sales.some(s => ["Running","Scheduled"].includes(s.state)) && <div className="mk-empty">
    <Calendar size={26}/><div><strong>No sales running</strong><p>Scheduled and active sales will appear here.</p></div><Link href="/admin/discounts/sale/new">Run a sale</Link>
  </div>}</>;
}
