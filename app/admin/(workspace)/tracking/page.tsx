import Link from "next/link";
import { ArrowRight, ArrowUpRight, Clapperboard, Megaphone, Pin, ShoppingBag, Store, LayoutGrid } from "lucide-react";
import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { adsTracking, CHANNEL_NAMES, type ChannelCell, type ChannelKey } from "@/lib/ads-tracking";
import { NavSection } from "@/components/admin-nav";
import { PixelCell } from "@/components/tracking/pixel-cell";
import "../../tracking.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ads tracking" };

const ICONS: Record<ChannelKey, typeof Pin> = { tiktok: Clapperboard, meta: Megaphone, pinterest: Pin, google: ShoppingBag };
const KEYS: ChannelKey[] = ["tiktok", "meta", "pinterest", "google"];
const STATE_LABELS = { server: "Browser + server", browser: "Browser only", off: "Off", none: "Not here" } as const;

function Cell({ cell, channel, siteName }: { cell: ChannelCell; channel: ChannelKey; siteName: string }) {
  const label = channel === "google" && cell.state === "server" ? "Feed ready" : STATE_LABELS[cell.state];
  if (cell.edit) return <PixelCell storefrontId={cell.edit.storefrontId} storefrontName={siteName} channel={cell.edit.channel} pixelId={cell.edit.pixelId}
    label={cell.edit.pixelId ? label : "Add pixel"} detail={cell.detail} state={cell.state} channelName={CHANNEL_NAMES[channel]} />;
  const body = <><span className="trk-dot" aria-hidden="true" /><span className="trk-cell-text"><span className="trk-cell-label">{label}</span><small>{cell.detail}</small></span></>;
  const props = { className: `trk-cell is-${cell.state}`, "data-channel": CHANNEL_NAMES[channel] };
  if (!cell.href) return <div {...props}>{body}</div>;
  return cell.external
    ? <a {...props} href={cell.href} target="_blank" rel="noopener noreferrer">{body}<ArrowUpRight className="trk-go" size={14} aria-hidden="true" /></a>
    : <Link {...props} href={cell.href}>{body}<ArrowRight className="trk-go" size={14} aria-hidden="true" /></Link>;
}

export default async function TrackingPage() {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const { sites, channels } = await adsTracking(storeId);
  return <>
    <NavSection href="/admin/tracking" />
    <div className="admin-page-heading">
      <div><span className="eyebrow">MEASURE WHAT YOUR ADS BRING IN</span><h1>Ads tracking</h1>
        <p>Every pixel, tag and product feed across your storefronts and stores, in one place. Each one links to where it&apos;s set.</p></div>
    </div>

    <section className="trk-channels" aria-label="Channels">
      {channels.map((c) => {
        const Icon = ICONS[c.key];
        const share = c.of ? c.on / c.of : 0;
        return <article key={c.key} className={`trk-channel is-${c.key}`}>
          <header><span className="trk-channel-icon"><Icon size={18} aria-hidden="true" /></span><h2>{c.name}</h2></header>
          {c.of === 0 ? <p className="trk-channel-count is-none">Nowhere to add it yet</p>
            : <p className="trk-channel-count"><strong>{c.on}</strong> of {c.of} {c.of === 1 ? "place" : "places"}</p>}
          <div className="trk-meter" role="img" aria-label={`${c.on} of ${c.of} set up`}><span style={{ width: `${Math.round(share * 100)}%` }} /></div>
          <p className="trk-channel-what">{c.what}</p>
          <footer>
            <span className={`trk-tag ${c.server ? "is-server" : c.on ? "is-browser" : "is-off"}`}>{c.server ? (c.key === "google" ? "Feed live" : "Server events on") : c.on ? "Browser only" : c.of === 0 ? "Nothing to track yet" : "Not set up"}</span>
            {c.setupHref && <Link href={c.setupHref} className="trk-channel-link">{c.setupLabel} <ArrowRight size={13} aria-hidden="true" /></Link>}
          </footer>
        </article>;
      })}
    </section>

    <section className="workspace-panel trk-panel" aria-labelledby="trk-sites">
      <div className="panel-heading"><div><h2 id="trk-sites">By storefront and store</h2>
        <p>&ldquo;Browser + server&rdquo; also sends purchases from our server, so ad blockers don&apos;t hide them. Click any cell to change it.</p></div></div>
      {sites.length === 0
        ? <div className="empty-state"><Store size={28} /><h3>Nothing to track yet</h3><p>Create a storefront or a single-product store, then add your pixels here.</p></div>
        : <div className="trk-table" role="table" aria-label="Tracking by storefront and store">
          <div className="trk-row trk-head" role="row">
            <span role="columnheader">Where you sell</span>
            {KEYS.map((k) => <span key={k} role="columnheader">{CHANNEL_NAMES[k]}</span>)}
          </div>
          {sites.map((s) => <div key={s.id} className="trk-row" role="row">
            <div className="trk-site" role="rowheader">
              <span className="trk-site-icon" aria-hidden="true">{s.kind === "storefront" ? <LayoutGrid size={16} /> : <Store size={16} />}</span>
              <span><strong>{s.name}</strong><small>{s.kind === "storefront" ? "Storefront" : "Single-product store"}{s.published ? "" : " · draft"}</small></span>
            </div>
            {KEYS.map((k) => <div key={k} role="cell"><Cell cell={s.channels[k]} channel={k} siteName={s.name} /></div>)}
          </div>)}
        </div>}
    </section>
  </>;
}
