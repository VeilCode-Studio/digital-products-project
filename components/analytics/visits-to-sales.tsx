import Link from "next/link";
import { ArrowRight, Info, TrendingDown, CircleCheck, Users } from "lucide-react";
import type { Analytics, Filters } from "@/lib/analytics";
import type { VisitsToSales } from "@/lib/analytics-data";
import { SALE_SOURCE_LABELS, type SaleSource } from "@/lib/arrival";
import { helpFor, PATH_STEPS, type PathCounts } from "@/lib/visit-path";

export type PathNames = { products: Record<string, { name: string }>; places: Record<string, string> };

const count = (value: number) => value.toLocaleString("en-US");
const people = (value: number, one: string, many: string) => `${count(value)} ${value === 1 ? one : many}`;
/** Small rates keep a decimal: 0.4% and 4% are very different news. */
function rate(value: number, from: number) {
  if (!from) return "—";
  const percent = (value / from) * 100;
  return `${percent > 0 && percent < 10 ? percent.toFixed(1).replace(/\.0$/, "") : Math.round(percent)}%`;
}
const day = (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function Verdict({ data, product }: { data: VisitsToSales; product: { id: string } | null }) {
  const { verdict } = data;
  const step = verdict.kind === "drop" ? PATH_STEPS.find((item) => item.key === verdict.step)! : null;
  const help = verdict.kind === "few" ? helpFor("few") : verdict.kind === "drop" ? helpFor(verdict.step, product) : null;
  const unit = product ? "people looking at this product" : "visits";
  const Icon = verdict.kind === "few" ? Users : verdict.kind === "drop" ? TrendingDown : CircleCheck;
  return <div className={`an-verdict is-${verdict.kind}`}>
    <span className="an-verdict-icon" aria-hidden><Icon size={18} /></span>
    <div>
      <h3>{verdict.kind === "few" ? "Too few visits to judge" : verdict.kind === "steady" ? "No step stands out" : `Biggest drop: ${step!.label[0].toLowerCase()}${step!.label.slice(1)}`}</h3>
      <p>{verdict.kind === "few" && <>With {count(verdict.from)} {unit}, a drop could just be chance. From about {verdict.needed} this will point to the step that loses the most. {help!.advice}</>}
        {verdict.kind === "steady" && <>No step is clearly below what to expect. Compare a longer period, or one store or source.</>}
        {verdict.kind === "drop" && <>{count(verdict.reached)} of {count(verdict.from)} got this far ({rate(verdict.reached, verdict.from)}). {verdict.basis === "own" ? `In the 90 days before it was ${rate(verdict.compared, 1)}.` : `Online shops often see around ${rate(verdict.compared, 1)}, though it varies a lot by shop.`} {help!.advice}</>}</p>
      {help && <div className="an-verdict-tools">{help.tools.map((tool) => <Link key={tool.href} href={tool.href}>{tool.label} <ArrowRight size={13} aria-hidden /></Link>)}</div>}
    </div>
  </div>;
}

function Breakdown({ title, first, rows, withVisits }: { title: string; first: string; rows: ({ key: string; name: string } & PathCounts)[]; withVisits: boolean }) {
  if (!rows.length) return null;
  return <details className="an-path-more">
    <summary>{title}</summary>
    <div className="table-scroll"><table className="an-table an-path-table">
      <thead><tr><th>{first}</th>{withVisits && <th>Visits</th>}<th>Looked</th><th>Added</th><th>Checkout</th><th>Paid</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.key}><td><strong>{row.name}</strong></td>{withVisits && <td>{count(row.visits)}</td>}<td>{count(row.viewed)}</td><td>{count(row.added)}</td><td>{count(row.checkouts)}</td><td>{count(row.paid)}</td></tr>)}</tbody>
    </table></div>
  </details>;
}

/** From visits to paid orders: each step, the one that loses the most, and the same by source, store and product. */
export function VisitsToSalesPanel({ data, funnel, filters, names }: { data: VisitsToSales; funnel: Analytics["funnel"]; filters: Filters; names: PathNames }) {
  const single = filters.product !== "all" ? { id: filters.product } : null;
  const steps = PATH_STEPS.filter((step) => !single || step.key !== "visits");
  const start = data.total[steps[0].key];
  const dropped = data.verdict.kind === "drop" ? data.verdict.step : null;
  const sourceName = filters.source === "all" ? "" : SALE_SOURCE_LABELS[filters.source];
  return <section className="workspace-panel an-path">
    <div className="panel-heading"><div><h2>Visits to sales</h2><p>{single ? "How many people who looked at this product went on to buy it." : "How far each visit to your store got."}</p></div></div>
    {data.codeSource ? <p className="an-empty">“{sourceName}” can only be told apart at checkout, so it has sales but no visits of its own. The visits themselves are counted under the site or link people came from.</p>
      : data.unavailable ? <p className="an-empty">Visits can&apos;t be loaded right now. Your sales figures aren&apos;t affected.</p>
      : <>
        <Verdict data={data} product={single} />
        <ol className="an-bars an-path-steps">{steps.map((step, index) => {
          const value = data.total[step.key], before = index ? data.total[steps[index - 1].key] : 0;
          return <li key={step.key} className={step.key === dropped ? "is-drop" : undefined}>
            <span>{step.label}</span>
            <b>{count(value)} {index > 0 && before > 0 && <small>· {rate(value, before)} of the step before</small>}</b>
            <span className="an-bar" aria-hidden><i style={{ width: `${value ? Math.max(1, (value / Math.max(1, start)) * 100) : 0}%` }} /></span>
          </li>;
        })}</ol>
        {start > 0 && <div className="an-path-tables">
          {filters.source === "all" && <Breakdown title="By source" first="Source" withVisits={!single} rows={data.sources.map((row) => ({ ...row, name: SALE_SOURCE_LABELS[row.key as SaleSource] ?? row.key }))} />}
          {filters.store === "all" && data.places.length > 1 && <Breakdown title="By store" first="Store" withVisits={!single} rows={data.places.map((row) => ({ ...row, name: names.places[row.key] ?? "Removed storefront" }))} />}
          {!single && <Breakdown title="By product" first="Product" withVisits={false} rows={data.products.map((row) => ({ ...row, name: names.products[row.key]?.name ?? "Removed product" }))} />}
        </div>}
      </>}
    <p className="an-path-all">All checkouts in this period, counted or not: <b>{people(funnel.started, "started", "started")}</b>, <b>{count(funnel.paid)} paid</b>, <b>{count(funnel.abandoned)} abandoned</b> and <b>{count(funnel.recovered)} recovered by link</b>.</p>
    <p className="an-sources-note"><Info size={14} aria-hidden /><span>
      {data.since ? `Visits counted since ${day(data.since)}. ` : !data.codeSource && !data.unavailable && "Visits are counted from now on. "}
      {data.notAsked > 0 && `${people(data.notAsked, "more arrival", "more arrivals")} came from the UK or EU and hadn't agreed to be counted, so ${data.notAsked === 1 ? "it isn't" : "they aren't"} in the steps. `}
      {filters.kind !== "all" && "The type filter doesn't apply to visits. "}
      Bots, link previews and your own visits are left out. If a store has its own domain, open it from PodStore once on each device you use, so it knows your visits.
    </span></p>
  </section>;
}
