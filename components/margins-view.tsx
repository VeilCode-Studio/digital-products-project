"use client";
import { Fragment, useMemo, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Check, ChevronDown, Download, ExternalLink, Percent, RefreshCw, Search } from "lucide-react";
import type { MarginRow } from "@/lib/margins";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SupplierUpdate, requestCosts, useSupplierUpdate } from "@/components/margins-update";
import { marginBothWays } from "@/lib/unit-margin";
import {
  csvOf, filterProducts, groupProducts, MARGIN_SORTS, MARGIN_TABS, overall, placeOf, statusOf, storeChoices, tabCounts, TARGET_CHOICES, updatePlan,
  type MarginProduct, type MarginSort, type MarginStatus, type MarginTab,
} from "@/lib/margins-shared";

const SUPPLIERS: Record<string, string> = { cj: "CJ Dropshipping", printful: "Printful", aliexpress: "AliExpress", alibaba: "Alibaba", other: "Supplier" };
const SUPPLIER_FILTERS = [["all", "All suppliers"], ["cj", "CJ Dropshipping"], ["printful", "Printful"], ["aliexpress", "AliExpress"], ["alibaba", "Alibaba"], ["other", "Other supplier"], ["none", "No supplier link"]];
const SOURCES: Record<string, string> = { manual: "entered by you", order: "from your last order", cj: "from CJ", printful: "from Printful" };
const STATUS: Record<MarginStatus, string> = { nocost: "Needs a cost", loss: "Loss making", low: "Low margin", healthy: "Healthy" };
const PAGE_SIZE = 15;
const TARGET_KEY = "podstore-margin-target";

// The target margin is a viewing preference, kept in this browser. Read through an external store so the
// server render (and first paint) use the default and nothing mismatches.
const targetListeners = new Set<() => void>();
const subscribeTarget = (listener: () => void) => { targetListeners.add(listener); window.addEventListener("storage", listener); return () => { targetListeners.delete(listener); window.removeEventListener("storage", listener); }; };
function useTarget(fallback: number) {
  const raw = useSyncExternalStore(subscribeTarget, () => window.localStorage.getItem(TARGET_KEY) ?? "", () => "");
  const saved = Number(raw);
  const set = (value: number) => { window.localStorage.setItem(TARGET_KEY, String(value)); targetListeners.forEach((listener) => listener()); };
  return [TARGET_CHOICES.includes(saved) ? saved : fallback, set] as const;
}

const ago = (value: string | null) => {
  if (!value) return "never";
  const days = Math.floor((Date.now() - Date.parse(value)) / 86400_000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
};
const typedCents = (text: string) => text.trim() === "" || !Number.isFinite(Number(text)) ? null : Math.round(Number(text) * 100);
const PAYS: Record<MarginRow["delivery"]["paidBy"], string> = { buyer: "Buyer pays it", store: "You pay it", "own-rate": "Buyer pays your rate", off: "Buyer pays it" };
const toInput = (cents: number | null) => cents === null ? "" : (cents / 100).toFixed(2);
const pct = (value: number | null) => value === null ? "—" : `${(value * 100).toFixed(1)}%`;
// Whole-list money always shows cents, so a column of prices lines up ($15.00, $16.04).
const cents = (amount: number, currency: string) => new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(amount / 100);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function Choice({ label, value, items, onChange }: { label: string; value: string; items: { value: string; label: string }[]; onChange: (value: string) => void }) {
  return <Select items={items} value={value} onValueChange={(next) => { if (next !== null) onChange(String(next)); }}>
    <SelectTrigger aria-label={label} className="mg-trigger"><SelectValue /></SelectTrigger>
    <SelectContent alignItemWithTrigger={false} align="start">{items.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
  </Select>;
}

function Badge({ margin, target }: { margin: number | null; target: number }) {
  if (margin === null) return <span className="mg-badge is-none">No cost yet</span>;
  const tone = margin >= target ? "is-good" : margin >= 0 ? "is-warn" : "is-bad";
  return <span className={`mg-badge ${tone}`}>{Math.round(margin * 100)}%</span>;
}

/** One variant: its costs are edited here, inside its product's expanded row. */
function VariantRow({ row, target }: { row: MarginRow; target: number }) {
  const router = useRouter();
  const [cost, setCost] = useState(toInput(row.unitCost));
  const [shipping, setShipping] = useState(toInput(row.supplierShipping));
  const [pending, setPending] = useState<string | null>(null);
  const dirty = cost !== toInput(row.unitCost) || shipping !== toInput(row.supplierShipping);
  const both = marginBothWays(row.price, typedCents(cost), typedCents(shipping), row.delivery), live = both.now.margin;

  const send = async (action: "cost" | "checked") => {
    setPending(action);
    try {
      const response = await fetch("/api/admin/margins", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, variantId: row.variantId, unitCost: cost, supplierShipping: shipping }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
      toast.success(action === "cost" ? "Cost saved" : "Marked as checked", { description: action === "checked" ? "We'll remind you again in a week." : undefined });
      router.refresh();
    } catch (failure) { toast.error((failure as Error).message); }
    setPending(null);
  };

  return <tr className={row.alert || (live !== null && live < target) ? "mg-flag" : ""}>
    <td>
      <strong>{row.label}</strong>
      <small>Sells for {cents(row.price, row.currency)}{row.unitCost !== null && row.costSource ? ` · cost ${SOURCES[row.costSource]}` : ""}</small>
      {row.alert && <small className="mg-alert"><AlertTriangle size={13} aria-hidden="true" /> {row.alert}</small>}
    </td>
    <td data-label="Unit cost"><label className="mg-money"><span>{row.currency.toUpperCase()}</span><input type="number" inputMode="decimal" min={0} step="0.01" value={cost} onChange={(event) => setCost(event.target.value)} placeholder="0.00" aria-label={`Unit cost for ${row.productName} ${row.label}`} /></label></td>
    <td data-label="Supplier shipping"><label className="mg-money"><span>{row.currency.toUpperCase()}</span><input type="number" inputMode="decimal" min={0} step="0.01" value={shipping} onChange={(event) => setShipping(event.target.value)} placeholder="0.00" aria-label={`Supplier shipping for ${row.productName} ${row.label}`} /></label><small>{shipping.trim() === "" ? "Not counted yet" : PAYS[row.delivery.paidBy]}</small></td>
    <td data-label="Margin"><Badge margin={live} target={target} />{both.now.profit !== null && <small>{cents(both.now.profit, row.currency)} a sale</small>}{both.other?.margin != null && <small>{Math.round(both.other.margin * 100)}% if {both.otherPays === "store" ? "you pay" : "the buyer pays"} shipping</small>}</td>
    <td data-label="Supplier">
      {row.supplierUrl ? <a className="mg-supplier" href={row.supplierUrl} target="_blank" rel="noreferrer">{SUPPLIERS[row.supplier ?? "other"]} <ExternalLink size={12} aria-hidden="true" /></a> : row.supplier === "printful" ? <strong className="mg-supplier">Printful</strong> : <small>No supplier link</small>}
      <small className={row.checkDue ? "mg-due" : ""}>{row.supplier === "cj" ? `Checked daily · ${ago(row.checkedAt)}` : row.supplierUrl ? `Checked ${ago(row.checkedAt)}` : row.supplier === "printful" ? "Printed to order" : "Add it in the store editor"}</small>
    </td>
    <td className="mg-act">
      {dirty ? <button type="button" className="button primary small" disabled={!!pending} onClick={() => send("cost")}>{pending === "cost" ? "Saving…" : "Save"}</button>
        : row.supplierUrl && row.supplier !== "cj" ? <button type="button" className="button secondary small" disabled={!!pending} onClick={() => send("checked")} title="The supplier's price is unchanged"><Check size={14} /> {pending === "checked" ? "Saving…" : "Checked"}</button> : null}
    </td>
  </tr>;
}

function ProductRow({ product, target, open, onToggle }: { product: MarginProduct; target: number; open: boolean; onToggle: () => void }) {
  const status = statusOf(product, target), money = (amount: number | null) => amount === null ? "—" : cents(Math.round(amount), product.currency);
  const missing = product.rows.length - product.costed;
  const router = useRouter(), [fetching, setFetching] = useState(false);
  const source = product.suppliers.includes("cj") ? "CJ" : product.suppliers.includes("printful") ? "Printful" : null;
  const fetchCosts = async () => {
    setFetching(true);
    try {
      const data = await requestCosts(product.id, "replace");
      const notes = [data.unmatched > 0 ? `${plural(data.unmatched, "variant")} not matched to a CJ option yet. Choose it in the product editor.` : "", data.remaining > 0 ? `${data.remaining} still to do. Press it again to finish.` : ""].filter(Boolean).join(" ");
      if (data.updated > 0) toast.success(`${plural(data.updated, "variant")} updated from ${source}`, { description: notes || undefined });
      else toast.warning("Nothing was updated", { description: notes || `${source} gave no prices for these.` });
      router.refresh();
    } catch (failure) { toast.error((failure as Error).message); }
    setFetching(false);
  };
  const retail = product.priceLow === product.priceHigh ? money(product.priceLow) : `${money(product.priceLow)} – ${money(product.priceHigh)}`;
  return <Fragment>
    <tr className={`mg-product${open ? " is-open" : ""}`}>
      <td><div className="mg-name-cell">
        <button type="button" className="mg-expand" aria-expanded={open} aria-controls={`mg-${product.id}`} onClick={onToggle} aria-label={`${open ? "Hide" : "Show"} variants of ${product.name}`}>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
        <span className="mg-thumb" aria-hidden="true">{product.image ? <Image src={product.image} alt="" width={38} height={38} unoptimized /> : <Percent size={16} />}</span>
        <span className="mg-name">
          <strong>{product.name}{!product.live && <em className="mg-draft">Draft</em>}</strong>
          <small>{product.sku ? `SKU: ${product.sku} · ` : ""}{plural(product.rows.length, "variant")}{missing > 0 && product.costed > 0 && <span className="mg-miss"> · {missing} without a cost</span>}</small>
        </span>
      </div></td>
      <td className="mg-num mg-hide-sm">{retail}</td>
      <td className="mg-num mg-hide-sm">{money(product.avgCost)}</td>
      <td className={`mg-num mg-hide-xs${product.avgProfit !== null && product.avgProfit < 0 ? " is-neg" : ""}`}>{money(product.avgProfit)}</td>
      <td className={`mg-num${product.avgMargin !== null && product.avgMargin < 0 ? " is-neg" : ""}`}>{pct(product.avgMargin)}</td>
      <td>
        <span className={`mg-status is-${status}`}>{STATUS[status]}</span>
        {product.needsCheck > 0 && <span className="mg-flagdot" title={`${plural(product.needsCheck, "variant")} to check with the supplier`}><AlertTriangle size={13} aria-label="Supplier check needed" /></span>}
      </td>
      <td className="mg-edit"><Link className="mg-link" href={`/admin/products/${encodeURIComponent(product.id)}`}>Edit store</Link></td>
    </tr>
    {open && <tr className="mg-detail" id={`mg-${product.id}`}><td colSpan={7}>
      {source && <div className="mg-sync"><span>{source === "CJ" ? "Costs and US shipping" : "US shipping"} straight from {source}, replacing what&apos;s here.</span>
        <button type="button" className="button secondary small" disabled={fetching} onClick={() => void fetchCosts()}><RefreshCw size={14} className={fetching ? "spin" : ""} aria-hidden="true" /> {fetching ? `Asking ${source}…` : `Update from ${source}`}</button></div>}
      <div className="table-scroll"><table className="mg-variants">
        <thead><tr><th>Variant</th><th>Unit cost</th><th>Supplier shipping</th><th>Margin</th><th>Supplier</th><th><span className="sl-sr">Actions</span></th></tr></thead>
        <tbody>{product.rows.map((row) => <VariantRow key={`${row.variantId}:${row.unitCost}:${row.supplierShipping}`} row={row} target={target} />)}</tbody>
      </table></div>
    </td></tr>}
  </Fragment>;
}

/** The Margins page (/admin/margins): one list of products with the margin they leave; costs are edited per variant inside each row. */
export function MarginsView({ rows: allRows, stores, target: defaultTarget }: { rows: MarginRow[]; stores: { id: string; name: string }[]; target: number }) {
  const [target, setTarget] = useTarget(defaultTarget);
  const [tab, setTab] = useState<MarginTab>("all"), [q, setQ] = useState(""), [supplier, setSupplier] = useState("all"), [sort, setSort] = useState<MarginSort>("margin-asc");
  const [store, setStore] = useState("all"), update = useSupplierUpdate();
  const [page, setPage] = useState(0), [openIds, setOpenIds] = useState<Set<string>>(new Set());

  const places = useMemo(() => storeChoices(allRows, stores), [allRows, stores]);
  // Choosing a store narrows the whole page to it: the list, the tabs, the figures on top and the export.
  const place = places.find((item) => item.id === store);
  const rows = useMemo(() => place ? allRows.filter((row) => placeOf(row) === place.id) : allRows, [allRows, place]);
  const products = useMemo(() => groupProducts(rows), [rows]);
  const counts = useMemo(() => tabCounts(products, target), [products, target]);
  const totals = useMemo(() => overall(rows), [rows]);
  const visible = useMemo(() => filterProducts(products, { tab, q, supplier, sort, target }), [products, tab, q, supplier, sort, target]);
  const plan = useMemo(() => updatePlan(visible), [visible]);
  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE)), at = Math.min(page, pages - 1);
  const shown = visible.slice(at * PAGE_SIZE, (at + 1) * PAGE_SIZE);
  const reset = <T,>(set: (value: T) => void) => (value: T) => { set(value); setPage(0); };

  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([csvOf(rows)], { type: "text/csv;charset=utf-8" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: `margins-${new Date().toISOString().slice(0, 10)}.csv` });
    link.click(); URL.revokeObjectURL(url);
  };
  const toggle = (id: string) => setOpenIds((current) => { const next = new Set(current); if (!next.delete(id)) next.add(id); return next; });

  if (!products.length) return <section className="workspace-panel"><div className="empty-state"><Percent size={28} /><h3>No physical products yet.</h3><p>Once a physical store has variants, their costs and margins appear here.</p></div></section>;

  return <>
    <div className="an-kpis mg-kpis">
      <div className="an-kpi"><span>Catalog margin</span><strong>{pct(totals.margin)}</strong><small>Profit as a share of price, costed variants</small></div>
      <div className="an-kpi"><span>Average profit per unit</span><strong>{totals.avgProfit === null ? "—" : cents(Math.round(totals.avgProfit), rows[0].currency)}</strong><small>After supplier cost, shipping you pay and fees</small></div>
      <div className="an-kpi"><span>Low margin</span><strong>{counts.low}</strong><small>Products below your {Math.round(target * 100)}% target</small></div>
      <div className="an-kpi"><span>Loss making</span><strong>{counts.loss}</strong><small>Products that lose money on a sale</small></div>
    </div>

    <section className="workspace-panel mg-panel" aria-labelledby="mg-title">
      <div className="mg-head">
        <h2 id="mg-title">Product margins</h2>
        <div className="mg-head-actions">
          <div className="mg-target"><span>Target margin</span>
            <Choice label="Target margin" value={String(target)} onChange={(value) => setTarget(Number(value))}
              items={[...new Set([...TARGET_CHOICES, defaultTarget])].sort((a, b) => a - b).map((value) => ({ value: String(value), label: `${Math.round(value * 100)}%` }))} />
          </div>
          <button type="button" className="button secondary mg-export" onClick={exportCsv}><Download size={15} aria-hidden="true" /> Export CSV</button>
          <SupplierUpdate.Button plan={plan} place={place?.name} update={update} />
        </div>
      </div>
      <SupplierUpdate.Progress update={update} />

      <div className={`mg-filters${places.length ? " has-stores" : ""}`}>
        <label className="mg-search"><Search size={15} aria-hidden="true" /><input type="search" value={q} onChange={(event) => reset(setQ)(event.target.value)} placeholder="Search by product, variant or SKU" aria-label="Search products" /></label>
        {places.length > 0 && <Choice label="Store" value={place?.id ?? "all"} onChange={reset(setStore)} items={[{ value: "all", label: "All stores" }, ...places.map((item) => ({ value: item.id, label: item.name }))]} />}
        <Choice label="Supplier" value={supplier} onChange={reset(setSupplier)} items={SUPPLIER_FILTERS.map(([value, label]) => ({ value, label }))} />
        <Choice label="Sort by" value={sort} onChange={(value) => setSort(value as MarginSort)} items={MARGIN_SORTS.map((choice) => ({ value: choice.key, label: choice.label }))} />
      </div>

      <div className="mg-tabs" role="tablist" aria-label="Filter products">
        {MARGIN_TABS.filter((item) => counts[item.key] > 0 || ["all", "low", "loss", "healthy"].includes(item.key)).map((item) =>
          <button key={item.key} type="button" role="tab" aria-selected={tab === item.key} className={tab === item.key ? "is-active" : ""} onClick={() => reset(setTab)(item.key)}>
            {item.label}<span>{counts[item.key]}</span>
          </button>)}
      </div>

      {shown.length ? <div className="table-scroll"><table className="mg-list">
        <thead><tr>
          <th>Product</th><th className="mg-num mg-hide-sm">Retail</th><th className="mg-num mg-hide-sm" title="Supplier cost, shipping you pay and card fees">Total cost</th>
          <th className="mg-num mg-hide-xs">Unit profit</th><th className="mg-num">Margin</th><th>Status</th><th><span className="sl-sr">Actions</span></th>
        </tr></thead>
        <tbody>{shown.map((product) => <ProductRow key={product.id} product={product} target={target} open={openIds.has(product.id)} onToggle={() => toggle(product.id)} />)}</tbody>
      </table></div>
        : <p className="mg-empty">{q || supplier !== "all" ? "No products match those filters." : "Nothing here right now."}{(q || place || supplier !== "all" || tab !== "all") && <button type="button" className="button secondary small" onClick={() => { setQ(""); setStore("all"); setSupplier("all"); setTab("all"); setPage(0); }}>Clear filters</button>}</p>}

      {visible.length > PAGE_SIZE && <div className="mg-pager">
        <span>Showing {at * PAGE_SIZE + 1}–{Math.min((at + 1) * PAGE_SIZE, visible.length)} of {visible.length}</span>
        <div><button type="button" className="button secondary small" disabled={at === 0} onClick={() => setPage(at - 1)}>Previous</button>
          <button type="button" className="button secondary small" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>Next</button></div>
      </div>}
    </section>

    <div className="workspace-note"><Check size={16} /> Margin is what&apos;s left after the supplier&apos;s price and estimated card fees (2.9% + 30¢), before ad spend. The supplier&apos;s US shipping comes off it too, unless the buyer pays it under your store&apos;s delivery settings. A product is judged on its thinnest variant. When you mark an order as ordered with what you paid, that becomes the cost automatically.</div>
  </>;
}
