"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ChevronDown, ChevronLeft, ChevronRight, LayoutGrid, Search, Store } from "lucide-react";
import type { ChannelCell, ChannelKey, TrackedSite } from "@/lib/ads-tracking";
import { CHANNEL_NAMES, hasFilters, PAGE_SIZES, trackingHref, TRACKING_KEYS, type TrackingQuery, type TrackingTab } from "@/lib/ads-tracking-query";
import { TrackingDrawer } from "./tracking-drawer";

export type TrackingListData = {
  rows: TrackedSite[]; total: number; everything: number; page: number; pages: number; size: number;
  counts: { all: number; storefronts: number; stores: number };
};

const TABS: { key: TrackingTab; label: string; count: keyof TrackingListData["counts"] }[] = [
  { key: "all", label: "All", count: "all" }, { key: "storefronts", label: "Storefronts", count: "storefronts" }, { key: "stores", label: "Single product", count: "stores" },
];

function Status({ cell, onOpen }: { cell: ChannelCell; onOpen: () => void }) {
  if (cell.state === "none") return <span className="trk-na" title={cell.detail}>N/A</span>;
  return <button type="button" className={`trk-status ${cell.action ? "is-action" : `is-${cell.state}`}`} title={cell.detail}
    onClick={(event) => { event.stopPropagation(); onOpen(); }}>
    <span className="trk-status-line">{!cell.action && <i className="trk-dot" aria-hidden="true" />}{cell.label}</span>
    {cell.tail && <small>{cell.tail}</small>}
  </button>;
}

/** Page numbers with the first, the last and the neighbours of the current one; the gaps become dots. */
function pageNumbers(page: number, pages: number): (number | "gap-a" | "gap-b")[] {
  const keep = new Set([1, pages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pages));
  const out: (number | "gap-a" | "gap-b")[] = [];
  [...keep].sort((a, b) => a - b).forEach((n, i, list) => { if (i && n - list[i - 1] > 1) out.push(i === 1 ? "gap-a" : "gap-b"); out.push(n); });
  return out;
}

/** Channels' table: search, tabs and filters in the URL, one page of rows, and a drawer with every channel for one store. `asked` opens its drawer. */
export function TrackingList({ data, query, asked }: { data: TrackingListData; query: TrackingQuery; asked: TrackedSite | null }) {
  const router = useRouter(), path = usePathname();
  const [pending, startTransition] = useTransition();
  const [text, setText] = useState(query.q), [seenQ, setSeenQ] = useState(query.q);
  const [drawer, setDrawer] = useState<{ id: string; channel: ChannelKey | null; open: boolean }>({ id: asked?.id ?? "", channel: null, open: !!asked });
  // Back, forward and "Clear filters" change the URL from outside; the box follows without fighting what's being typed.
  if (query.q !== seenQ) { setSeenQ(query.q); if (query.q !== text.trim()) setText(query.q); }

  const go = (patch: Partial<TrackingQuery>, replace = false) => {
    const next: TrackingQuery = { ...query, page: 1, ...patch };
    startTransition(() => {
      const href = trackingHref(path, next);
      if (replace) router.replace(href, { scroll: false }); else router.push(href, { scroll: false });
    });
  };
  useEffect(() => {
    if (text.trim() === query.q) return;
    const timer = setTimeout(() => go({ q: text.trim() }, true), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const site = data.rows.find((row) => row.id === drawer.id) ?? (asked?.id === drawer.id ? asked : null);
  const open = (row: TrackedSite, channel: ChannelKey | null) => setDrawer({ id: row.id, channel, open: true });
  const from = data.total ? (data.page - 1) * data.size + 1 : 0, to = Math.min(data.page * data.size, data.total);
  const filtered = hasFilters(query);

  return <section className="workspace-panel trk-panel" aria-labelledby="trk-sites">
    <div className="trk-bar">
      <h2 id="trk-sites" className="sl-sr">Channels by store</h2>
      <div className="trk-tabs" role="tablist" aria-label="Kind of place">
        {TABS.map((tab) => <button key={tab.key} type="button" role="tab" aria-selected={query.tab === tab.key} className={query.tab === tab.key ? "is-active" : ""} onClick={() => go({ tab: tab.key })}>
          {tab.label}<span>{data.counts[tab.count]}</span></button>)}
      </div>
      <label className="trk-search"><Search size={16} aria-hidden="true" />
        <input type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder="Search name, product or ID" aria-label="Search by name, product or ID" /></label>
    </div>
    <div className="trk-filters">
      <label><span>Channel</span><select value={query.platform} onChange={(event) => go({ platform: event.target.value as TrackingQuery["platform"] })}>
        <option value="all">All channels</option>{TRACKING_KEYS.map((key) => <option key={key} value={key}>{CHANNEL_NAMES[key]}</option>)}</select></label>
      <label><span>Setup</span><select value={query.setup} onChange={(event) => go({ setup: event.target.value as TrackingQuery["setup"] })}>
        <option value="all">Any setup</option><option value="on">Set up</option><option value="off">Not set up</option><option value="attention">Needs attention</option></select></label>
      <label><span>Publication</span><select value={query.pub} onChange={(event) => go({ pub: event.target.value as TrackingQuery["pub"] })}>
        <option value="all">Live and draft</option><option value="published">Live</option><option value="draft">Draft</option></select></label>
      {filtered && <button type="button" className="trk-clear" onClick={() => { setText(""); go({ q: "", platform: "all", setup: "all", pub: "all" }); }}>Clear filters</button>}
    </div>

    <div className="trk-scroll" aria-busy={pending} data-pending={pending || undefined}>
      <table className="trk-table" role="table" aria-label="Channels by store">
        <thead><tr>
          <th scope="col" className="trk-th-site">Store</th>
          {TRACKING_KEYS.map((key) => <th key={key} scope="col">{CHANNEL_NAMES[key]}</th>)}
          <th scope="col" className="trk-th-go"><span className="sl-sr">Open</span></th>
        </tr></thead>
        <tbody role="rowgroup">
          {data.rows.map((row) => <tr key={row.id} role="row" onClick={() => open(row, null)}>
            <td className="trk-td-site" role="cell">
              <button type="button" className="trk-site" onClick={(event) => { event.stopPropagation(); open(row, null); }} aria-label={`Open channels for ${row.name}, ${row.code}`}>
                <span className="trk-site-icon" aria-hidden="true">{row.kind === "storefront" ? <LayoutGrid size={18} /> : <Store size={18} />}</span>
                <span><strong>{row.name}</strong><small>{row.kind === "storefront" ? "Storefront" : "Single product"} · {row.published ? "Live" : "Draft"} · {row.code}</small></span>
              </button>
            </td>
            {TRACKING_KEYS.map((key) => <td key={key} role="cell" aria-label={CHANNEL_NAMES[key]}><span className="trk-mobile-channel" aria-hidden="true">{CHANNEL_NAMES[key]}</span><Status cell={row.channels[key]} onOpen={() => open(row, key)} /></td>)}
            <td className="trk-td-go" aria-hidden="true"><ChevronRight size={18} /></td>
          </tr>)}
        </tbody>
      </table>
      {data.rows.length === 0 && <div className="trk-empty">
        {data.everything === 0 ? <><Store size={26} aria-hidden="true" /><h3>No stores yet</h3><p>Create a storefront or a single-product store, then connect it here.</p></>
          : <><Search size={26} aria-hidden="true" /><h3>No places match</h3><p>Try a different name, product or ID, or clear the filters.</p>
            <button type="button" className="button secondary small" onClick={() => { setText(""); go({ tab: "all", q: "", platform: "all", setup: "all", pub: "all" }); }}>Clear filters</button></>}
      </div>}
    </div>

    <footer className="trk-pager">
      <span>{data.total ? `${from} to ${to} of ${data.total}` : "0 results"}</span>
      <div className="trk-pager-controls">
        <label className="trk-size"><span>Rows per page</span>
          <span className="trk-size-select"><select value={query.size} onChange={(event) => go({ size: Number(event.target.value) })} aria-label="Rows per page">{PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}</select><ChevronDown size={14} aria-hidden="true" /></span></label>
        <nav aria-label="Pages">
          <button type="button" className="trk-page" disabled={data.page <= 1} onClick={() => go({ page: data.page - 1 })} aria-label="Previous page"><ChevronLeft size={16} aria-hidden="true" /></button>
          {pageNumbers(data.page, data.pages).map((n) => typeof n === "number"
            ? <button key={n} type="button" className={`trk-page${n === data.page ? " is-current" : ""}`} aria-current={n === data.page ? "page" : undefined} onClick={() => go({ page: n })}>{n}</button>
            : <span key={n} className="trk-gap" aria-hidden="true">…</span>)}
          <button type="button" className="trk-page" disabled={data.page >= data.pages} onClick={() => go({ page: data.page + 1 })} aria-label="Next page"><ChevronRight size={16} aria-hidden="true" /></button>
        </nav>
      </div>
    </footer>

    <TrackingDrawer site={site} channel={drawer.channel} open={drawer.open} onOpenChange={(next) => setDrawer((current) => ({ ...current, open: next }))} />
  </section>;
}
