"use client";
import { Fragment, useEffect, useMemo, useState } from "react";
import { ArrowUpDown, ChevronLeft, ChevronRight, Search, Store, X } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { applyView, FIRST_VIEW, pageNumbers, SIZES, SORTS, stateKey, viewAddress, type RecordFacts, type RecordView, type SortKey, type SortLabels } from "@/lib/record-list";
import "./record-list.css";

const SIZE_ITEMS = SIZES.map((size) => ({ value: String(size), label: String(size) }));

export function StateChip({ state }: { state: string }) {
  return <span className={`sale-state is-${stateKey(state)}`}>{state}</span>;
}

/**
 * A long list with status filters, search, a storefront filter, sorting and pages. The table is the caller's: it
 * gets the rows to show. Under 900px of its own width each row becomes a card, labelled by its cells' data-label.
 */
export function RecordList<T>({ rows, facts, states, always, stores, initial, noun, searchLabel, sorts = SORTS, privateSearch = false, storeScope, filterKey, extraFilters, beforeTable, children }: {
  rows: T[]; facts: (row: T) => RecordFacts;
  /** Every status, in the order offered. Ones without rows are left out unless they're in `always`. */
  states: readonly string[]; always: readonly string[];
  stores: { id: string; name: string }[]; initial: RecordView; noun: { one: string; many: string }; searchLabel: string; sorts?: SortLabels;
  /** Keeps what is searched for out of the address, for lists of people. */
  privateSearch?: boolean;
  storeScope?: string;
  filterKey?: string;
  extraFilters?: React.ReactNode;
  beforeTable?: React.ReactNode;
  children: (rows: T[]) => React.ReactNode;
}) {
  const [view, setView] = useState(() => sorts[initial.sort] ? initial : { ...initial, sort: FIRST_VIEW.sort });
  const [previousFilter, setPreviousFilter] = useState(filterKey);
  if ((storeScope && storeScope !== view.store) || filterKey !== previousFilter) {
    setPreviousFilter(filterKey);
    setView({ ...view, store: storeScope ?? view.store, page: 1 });
  }
  const result = useMemo(() => applyView(rows, facts, view), [rows, facts, view]);
  // Any new choice starts at the first page.
  const set = (patch: Partial<RecordView>) => setView((current) => ({ ...current, page: 1, ...patch }));
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = viewAddress(window.location.pathname, privateSearch ? { ...view, q: "" } : view, window.location.search);
      if (next !== window.location.pathname + window.location.search) window.history.replaceState(null, "", next);
    }, 250);
    return () => clearTimeout(timer);
  }, [view, privateSearch]);

  const chosen = states.find((state) => stateKey(state) === view.state);
  const chips = [{ key: "all", label: privateSearch ? "All contacts" : "All" }, ...states.map((label) => ({ key: stateKey(label), label }))
    .filter(({ key, label }) => always.includes(label) || result.counts[key] || view.state === key)];
  const sortItems = Object.entries(sorts).map(([value, label]) => ({ value, label }));
  const storeItems = [{ value: "all", label: "All stores" }, ...stores.map((store) => ({ value: store.id, label: store.name }))];
  const narrowed = !!view.q.trim() || view.state !== "all" || (!storeScope && view.store !== "all");
  const said = `${result.total.toLocaleString("en-US")} ${chosen ? `${chosen.toLowerCase()} ` : ""}${result.total === 1 ? noun.one : noun.many}`;

  return <div className="rl">
    <div className="rl-states" role="group" aria-label="Filter by status">
      {chips.map(({ key, label }) => <button key={key} type="button" aria-pressed={view.state === key} onClick={() => set({ state: key })}>{label}<span>{(result.counts[key] ?? 0).toLocaleString("en-US")}</span></button>)}
    </div>
    <div className="rl-tools">
      <div className="rl-search" role="search">
        <Search size={16} aria-hidden />
        <input type="search" value={view.q} maxLength={80} aria-label={searchLabel} placeholder={searchLabel} onChange={(event) => set({ q: event.target.value })} />
        {view.q && <button type="button" aria-label="Clear search" onClick={() => set({ q: "" })}><X size={14} aria-hidden /></button>}
      </div>
      {stores.length > 0 && <Select items={storeItems} value={view.store} onValueChange={(next) => { if (next) set({ store: String(next) }); }}>
        <SelectTrigger aria-label="Storefront" className="rl-select"><Store size={15} aria-hidden /><SelectValue /></SelectTrigger>
        <SelectContent>{storeItems.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
      </Select>}
      {extraFilters}
      <Select items={sortItems} value={view.sort} onValueChange={(next) => { if (next) set({ sort: next as SortKey }); }}>
        <SelectTrigger aria-label="Sort by" className="rl-select"><ArrowUpDown size={15} aria-hidden /><SelectValue /></SelectTrigger>
        <SelectContent>{sortItems.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
      </Select>
    </div>
    {beforeTable}
    <p className="sl-sr" role="status">{said}, {sorts[view.sort]?.toLowerCase()}</p>
    {result.total ? children(result.rows) : <div className="empty-state rl-none">
      <Search size={24} aria-hidden />
      <h3>{chosen && !view.q.trim() ? `No ${chosen.toLowerCase()} ${noun.many}${storeScope || view.store === "all" ? "" : " in this storefront"}.` : `No ${noun.many} match.`}</h3>
      {narrowed && <button type="button" className="button secondary small" onClick={() => setView((current) => ({ ...FIRST_VIEW, store: storeScope ?? "all", sort: current.sort, size: current.size }))}>Clear filters</button>}
    </div>}
    {result.total > 0 && <footer className="rl-pages">
      <span>{result.total <= view.size ? said : `${result.start + 1} to ${result.start + result.rows.length} of ${said}`}</span>
      <span className="rl-size">Rows per page</span><Select items={SIZE_ITEMS} value={String(view.size)} onValueChange={(next) => { if (next) set({ size: Number(next) }); }}>
        <SelectTrigger aria-label="Rows per page" className="rl-select"><SelectValue /></SelectTrigger>
        <SelectContent>{SIZE_ITEMS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
      </Select>
      <nav aria-label={`Pages of ${noun.many}`}>
        <button type="button" aria-label="Previous page" disabled={result.page === 1} onClick={() => set({ page: result.page - 1 })}><ChevronLeft size={16} aria-hidden /></button>
        {pageNumbers(result.page, result.pages).map((number, index) => <Fragment key={number ?? `gap-${index}`}>{number === null ? <span aria-hidden="true">…</span>
          : <button type="button" aria-label={`Page ${number}`} aria-current={number === result.page ? "page" : undefined} onClick={() => set({ page: number })}>{number}</button>}</Fragment>)}
        <button type="button" aria-label="Next page" disabled={result.page === result.pages} onClick={() => set({ page: result.page + 1 })}><ChevronRight size={16} aria-hidden /></button>
      </nav>
    </footer>}
  </div>;
}
