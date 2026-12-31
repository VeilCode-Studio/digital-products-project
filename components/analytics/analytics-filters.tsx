"use client";
import { useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RANGES, type Filters, type KindFilter, type RangeKey } from "@/lib/analytics";
import { SALE_SOURCE_LABELS } from "@/lib/arrival";

type Named = { id: string; name: string };

/** Wraps the filters and the report, dimming the report while new numbers load. */
export function AnalyticsFrame({ filters, products, stores, children }: { filters: Filters; products: Named[]; stores: Named[]; children: React.ReactNode }) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const pathname = usePathname();
  const apply = (next: Partial<Filters>) => {
    const merged = { ...filters, ...next };
    const params = new URLSearchParams({ range: merged.range });
    if (merged.range === "custom") { params.set("from", merged.from); params.set("to", merged.to); }
    if (merged.kind !== "all") params.set("kind", merged.kind);
    if (merged.product !== "all") params.set("product", merged.product);
    if (merged.store !== "all") params.set("store", merged.store);
    if (merged.source !== "all") params.set("source", merged.source);
    startTransition(() => router.push(`${pathname}?${params}`, { scroll: false }));
  };
  return <>
    <FilterBar key={`${filters.from}-${filters.to}`} filters={filters} products={products} stores={stores} onChange={apply} pending={pending} />
    <div className="an-report" data-pending={pending || undefined} aria-busy={pending || undefined}>{children}</div>
  </>;
}

function FilterBar({ filters, products, stores, onChange, pending }: { filters: Filters; products: Named[]; stores: Named[]; onChange: (next: Partial<Filters>) => void; pending: boolean }) {
  const [from, setFrom] = useState(filters.from);
  const [to, setTo] = useState(filters.to);
  const today = new Date().toISOString().slice(0, 10);
  const rangeItems = Object.entries(RANGES).map(([value, label]) => ({ value, label }));
  const productItems = [{ value: "all", label: "All products" }, ...products.map((product) => ({ value: product.id, label: product.name }))];
  const storeItems = [{ value: "all", label: "All stores" }, ...stores.map((store) => ({ value: store.id, label: store.name }))];
  const sourceItems = [{ value: "all", label: "All sources" }, ...Object.entries(SALE_SOURCE_LABELS).map(([value, label]) => ({ value, label }))];
  const kinds: { value: KindFilter; label: string }[] = [{ value: "all", label: "All" }, { value: "digital", label: "Digital" }, { value: "physical", label: "Physical" }];

  return <div className="an-filters" role="group" aria-label="Report filters">
    <div className="an-filter">
      <span className="an-filter-label" id="an-range-label">Period</span>
      <Select items={rangeItems} value={filters.range} onValueChange={(value) => {
        if (value === null) return;
        if (value === "custom") onChange({ range: "custom", from, to });
        else onChange({ range: value as RangeKey });
      }}>
        <SelectTrigger aria-labelledby="an-range-label" className="an-trigger"><SelectValue /></SelectTrigger>
        <SelectContent>{rangeItems.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
      </Select>
    </div>

    {filters.range === "custom" && <form className="an-dates" onSubmit={(event) => { event.preventDefault(); onChange({ range: "custom", from, to }); }}>
      <label className="an-filter"><span className="an-filter-label">From</span><input type="date" value={from} max={to || today} onChange={(event) => setFrom(event.target.value)} required /></label>
      <label className="an-filter"><span className="an-filter-label">To</span><input type="date" value={to} min={from} max={today} onChange={(event) => setTo(event.target.value)} required /></label>
      <button type="submit" className="button secondary an-apply" disabled={pending || (from === filters.from && to === filters.to)}>Apply</button>
    </form>}

    <div className="an-filter">
      <span className="an-filter-label" id="an-kind-label">Type</span>
      <div className="an-segment" role="radiogroup" aria-labelledby="an-kind-label">
        {kinds.map((kind) => <button key={kind.value} type="button" role="radio" aria-checked={filters.kind === kind.value} className={filters.kind === kind.value ? "active" : ""} onClick={() => filters.kind !== kind.value && onChange({ kind: kind.value })}>{kind.label}</button>)}
      </div>
    </div>

    {stores.length > 1 && <PickFilter id="store" label="Store" items={storeItems} value={filters.store} onPick={(store) => onChange({ store, product: "all" })} />}
    <PickFilter id="source" label="Source" items={sourceItems} value={filters.source} onPick={(source) => onChange({ source: source as Filters["source"] })} />
    <PickFilter id="product" label="Product" items={productItems} value={filters.product} onPick={(product) => onChange({ product })} />

    {pending && <span className="an-loading" role="status">Updating…</span>}
  </div>;
}

function PickFilter({ id, label, items, value, onPick }: { id: string; label: string; items: { value: string; label: string }[]; value: string; onPick: (value: string) => void }) {
  return <div className="an-filter an-filter-pick">
    <span className="an-filter-label" id={`an-${id}-label`}>{label}</span>
    <Select items={items} value={value} onValueChange={(next) => { if (next !== null) onPick(String(next)); }}>
      <SelectTrigger aria-labelledby={`an-${id}-label`} className="an-trigger an-trigger-wide"><SelectValue /></SelectTrigger>
      <SelectContent>{items.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
    </Select>
  </div>;
}
