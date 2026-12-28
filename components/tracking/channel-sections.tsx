"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { ChannelCell, ChannelKey, TrackedSite } from "@/lib/ads-tracking";
import { CHANNEL_NAMES, TRACKING_KEYS } from "@/lib/ads-tracking-query";
import { ChannelLogo } from "./brand-logos";
import { PixelEditor } from "./pixel-editor";
import { WebsiteSteps } from "./website-steps";

const status = (cell: ChannelCell) => cell.state === "none" ? "Not here" : cell.action ? "Not set up" : cell.state === "browser" ? "Browser only" : cell.label;

function Section({ site, channel, cell, focused }: { site: TrackedSite; channel: ChannelKey; cell: ChannelCell; focused: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { if (focused) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [focused]);
  const main = cell.href && !cell.website?.connected;
  return <section ref={ref} className={`trk-sec${focused ? " is-focus" : ""}`} aria-labelledby={`trk-sec-${channel}`}>
    <header>
      <span className="trk-sec-logo"><ChannelLogo channel={channel} size={20} /></span>
      <h3 id={`trk-sec-${channel}`}>{CHANNEL_NAMES[channel]}</h3>
      <span className={`trk-pill is-${cell.state}`}>{status(cell)}</span>
    </header>
    <p>{cell.detail}</p>
    {cell.next && <p className="trk-next"><b>Next:</b> {cell.next}</p>}
    {cell.edit && <PixelEditor key={`${site.id}-${channel}-${cell.edit.pixelId ?? ""}`} storefrontId={cell.edit.storefrontId} channel={cell.edit.channel} pixelId={cell.edit.pixelId} />}
    {main && <Link className={`button ${cell.next ? "primary" : "secondary"} small trk-sec-link`} href={cell.href!}>{cell.linkLabel ?? "Open the Brand tab"} <ArrowRight size={14} aria-hidden="true" /></Link>}
    {cell.website && <WebsiteSteps key={`${site.id}-${channel}`} setup={cell.website} />}
    {cell.href && !main && <Link className="trk-sec-more" href={cell.href}>{cell.linkLabel}</Link>}
  </section>;
}

/** Every channel for one store: its status, the next step, and the step itself where it can be done here. */
export function ChannelSections({ site, channel = null }: { site: TrackedSite; channel?: ChannelKey | null }) {
  return TRACKING_KEYS.map((key) => <Section key={key} site={site} channel={key} cell={site.channels[key]} focused={channel === key} />);
}
