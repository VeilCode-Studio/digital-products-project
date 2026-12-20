import Link from "next/link";
import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { adsTrackingPage, type ChannelSummary } from "@/lib/ads-tracking";
import { parseTrackingQuery } from "@/lib/ads-tracking-query";
import { NavSection } from "@/components/admin-nav";
import { ChannelLogo } from "@/components/tracking/brand-logos";
import { TrackingList } from "@/components/tracking/tracking-list";
import "../../tracking.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ads tracking" };

/** One short line under the bar: how it reports, or the one thing to do about it. */
function caption(c: ChannelSummary) {
  if (c.of === 0) return "Nowhere to add it yet";
  if (c.server) return c.key === "google" ? "Feed live" : "Server events on";
  if (c.on) return "Browser only";
  return "Not set up";
}

export default async function TrackingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const query = parseTrackingQuery(await searchParams);
  const { channels, ...list } = await adsTrackingPage(storeId, query);
  return <>
    <NavSection href="/admin/tracking" />
    <div className="admin-page-heading">
      <div><span className="eyebrow">MEASURE WHAT YOUR ADS BRING IN</span><h1>Ads tracking</h1>
        <p>Every pixel, tag and product feed across your storefronts and stores. Open a row to set one up.</p></div>
    </div>

    <section className="trk-channels" aria-label="Channels">
      {channels.map((c) => <article key={c.key} className={`trk-channel is-${c.key}`}>
        <header>
          <span className="trk-channel-icon"><ChannelLogo channel={c.key} size={22} /></span>
          <h2>{c.name}</h2>
          <p className="trk-channel-count" aria-label={`${c.on} of ${c.of} set up`}><strong>{c.on}</strong><span> / {c.of}</span></p>
        </header>
        <div className="trk-meter" role="img" aria-label={`${c.on} of ${c.of} set up`}><span style={{ width: `${c.of ? Math.round((c.on / c.of) * 100) : 0}%` }} /></div>
        <p className="trk-channel-note">
          <span className={c.server ? "is-server" : c.on ? "is-browser" : ""}>{caption(c)}</span>
          {c.setupHref && <Link href={c.setupHref}>{c.setupLabel}</Link>}
        </p>
      </article>)}
    </section>

    <TrackingList data={list} query={query} />
  </>;
}
