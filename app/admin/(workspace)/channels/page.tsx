import Link from "next/link";
import { CircleAlert, ExternalLink } from "lucide-react";
import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { adsTrackingPage, type ChannelSummary } from "@/lib/ads-tracking";
import { parseTrackingQuery } from "@/lib/ads-tracking-query";
import { NavSection } from "@/components/admin-nav";
import { ChannelLogo } from "@/components/tracking/brand-logos";
import { ChannelSections } from "@/components/tracking/channel-sections";
import { TrackingList } from "@/components/tracking/tracking-list";
import "../../tracking.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Channels" };

/** One short line under the bar: what needs doing, or how it's going. */
function caption(c: ChannelSummary) {
  if (c.of === 0) return "Nowhere to add it yet";
  if (c.attention) return `${c.attention} need${c.attention === 1 ? "s" : ""} attention`;
  if (!c.on) return "Not set up";
  return c.key === "tiktok" || c.key === "meta" ? (c.server ? "Server events on" : "Browser only") : "Connected";
}

export default async function ChannelsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const params = await searchParams, query = parseTrackingQuery(params);
  const wanted = typeof params.store === "string" ? params.store : null;
  const { channels, alerts, only, asked, ...list } = await adsTrackingPage(storeId, query, wanted);
  return <>
    <NavSection href="/admin/channels" />
    <div className="admin-page-heading">
      <div><span className="eyebrow">WHERE SHOPPERS FIND YOU</span><h1>Channels</h1>
        <p>{only ? "Connect your website once to Google, Pinterest and your ad accounts. Each shows where it stands and what's next." : "What each of your stores is connected to, and what's next. Open a store to set one up."}</p></div>
    </div>

    {!only && alerts.length > 0 && <section className="trk-alert" aria-label="Needs attention">
      <CircleAlert size={18} aria-hidden="true" />
      <div><strong>{alerts.length === 1 ? `${alerts[0].name} has a connection to check` : `${alerts.length} stores have connections to check`}</strong>
        <ul>{alerts.slice(0, 4).map((alert) => <li key={alert.id}><Link href={`/admin/channels?store=${encodeURIComponent(alert.id)}`}>{alert.name}</Link>{alert.channels.map((c) => <span key={c.name}><b>{c.name}:</b> {c.next}</span>)}</li>)}</ul>
        {alerts.length > 4 && <Link href="/admin/channels?setup=attention">See all {alerts.length}</Link>}</div>
    </section>}

    {only ? <section className="trk-one" aria-labelledby="trk-one-name">
      <header><h2 id="trk-one-name">{only.name}</h2>
        <a href={only.url} target="_blank" rel="noopener noreferrer">{only.url.replace(/^https?:\/\//, "")}<ExternalLink size={13} aria-hidden="true" /></a>
        <span className={`trk-pill${only.published ? " is-server" : ""}`}>{only.published ? "Live" : "Draft"}</span></header>
      <div className="trk-one-grid"><ChannelSections site={only} /></div>
    </section> : <>
      <section className="trk-channels" aria-label="Channels">
        {channels.map((c) => <article key={c.key} className={`trk-channel is-${c.key}`}>
          <header>
            <span className="trk-channel-icon"><ChannelLogo channel={c.key} size={20} /></span>
            <h2>{c.name}</h2>
            <p className="trk-channel-count" aria-label={`${c.on} of ${c.of} set up`}><strong>{c.on}</strong><span> / {c.of}</span></p>
          </header>
          <div className="trk-meter" role="img" aria-label={`${c.on} of ${c.of} set up`}><span style={{ width: `${c.of ? Math.round((c.on / c.of) * 100) : 0}%` }} /></div>
          <p className="trk-channel-note"><span className={c.attention ? "is-attention" : c.server ? "is-server" : c.on ? "is-browser" : ""}>{caption(c)}</span></p>
        </article>)}
      </section>
      <TrackingList key={wanted ?? ""} data={list} query={query} asked={asked} />
    </>}
  </>;
}
