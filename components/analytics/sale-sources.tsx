import Link from "next/link";
import { ArrowRight, Clock, Info, Globe, Handshake, Link2, Mail, Megaphone, MousePointerClick, PanelTop, Pin, Search, Tag, Music2, type LucideIcon } from "lucide-react";
import type { SourceRow } from "@/lib/analytics";
import type { SaleSource } from "@/lib/arrival";

const ICONS: Record<SaleSource, LucideIcon> = {
  affiliate: Handshake, popup: PanelTop, email: Mail, short_link: Link2, pinterest: Pin, tiktok: Music2, meta: Megaphone,
  google: Search, other_site: Globe, discount: Tag, direct: MousePointerClick, untracked: Clock,
};

const DETAIL_LABEL: Partial<Record<SaleSource, string>> = {
  affiliate: "Top partners", popup: "Codes", email: "Campaigns", short_link: "Links", other_site: "Sites", discount: "Codes",
  pinterest: "Campaigns", tiktok: "Campaigns", meta: "Campaigns", google: "Campaigns",
};

/** Sales by the one source each is credited to, ranked by revenue, with the names behind each source. */
export function SaleSources({ rows, money }: { rows: SourceRow[]; money: (amount: number) => string }) {
  const peak = Math.max(1, ...rows.map((row) => row.revenue));
  const tracked = rows.filter((row) => row.key !== "untracked");
  const onlyUntracked = rows.length > 0 && tracked.length === 0;
  return <section className="workspace-panel an-sources">
    <div className="panel-heading">
      <div><h2>Where sales came from</h2><p>Each sale counts once, for the most specific thing that brought the shopper in.</p></div>
      <Link className="an-sources-link" href="/admin/tracking">Ads tracking <ArrowRight size={14} aria-hidden /></Link>
    </div>
    {rows.length ? <ol className="an-source-list">{rows.map((row) => {
      const Icon = ICONS[row.key];
      const muted = row.key === "untracked" || row.key === "direct";
      return <li key={row.key} className={muted ? "is-muted" : undefined}>
        <span className="an-source-icon" aria-hidden><Icon size={16} /></span>
        <div className="an-source-name">
          <strong>{row.label}</strong>
          {row.top.length > 0 && DETAIL_LABEL[row.key] && <small>{DETAIL_LABEL[row.key]}: {row.top.map((t) => `${t.name}${t.orders > 1 ? ` (${t.orders})` : ""}`).join(", ")}</small>}
          {row.key === "direct" && <small>Typed the address, a bookmark, or an app that hides where it came from</small>}
          {row.key === "untracked" && <small>Placed before sources were recorded</small>}
        </div>
        <span className="an-source-bar" aria-hidden><i style={{ width: `${Math.max(2, (row.revenue / peak) * 100)}%` }} /></span>
        <div className="an-source-figures">
          <b>{money(row.revenue)}</b>
          <small>{Math.round(row.share * 100)}% · {row.orders} {row.orders === 1 ? "order" : "orders"}</small>
        </div>
      </li>;
    })}</ol> : <p className="an-empty">No sales in this period yet.</p>}
    <p className="an-sources-note"><Info size={14} aria-hidden /><span>
      {onlyUntracked ? "These orders came in before PodStore started recording sources on 20 December 2026. New sales will show where they came from. " : "Recorded since 20 December 2026. "}
      Order of credit: affiliate, pop-up code, short link, email campaign, then the site or ad the shopper arrived from, then a discount code.
    </span></p>
  </section>;
}
