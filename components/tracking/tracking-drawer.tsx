"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { ArrowUpRight, LayoutGrid, Store, X } from "lucide-react";
import { CHANNEL_NAMES, type ChannelCell, type ChannelKey, type TrackedSite } from "@/lib/ads-tracking";
import { TRACKING_KEYS } from "@/lib/ads-tracking-query";
import { ChannelLogo } from "./brand-logos";
import { PixelEditor } from "./pixel-editor";

const STATE_WORDS = { server: "Browser + server", browser: "Browser only", off: "Not set up", none: "Not here" } as const;

function linkLabel(href: string) {
  if (href.startsWith("/feeds/")) return "View the feed";
  if (href.startsWith("/admin/apps")) return "Open Apps";
  if (href.startsWith("/admin/pinterest")) return href.includes("tab=settings") ? "Open Pinterest settings" : "Open Pinterest";
  if (href.includes("#brand")) return "Open the Brand tab";
  return "Open the editor";
}

function Section({ site, channel, cell, focused }: { site: TrackedSite; channel: ChannelKey; cell: ChannelCell; focused: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { if (focused) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [focused]);
  const state = cell.state === "off" && !cell.action && cell.label !== "Not set up" ? cell.label : STATE_WORDS[cell.state];
  return <section ref={ref} className={`trk-sec${focused ? " is-focus" : ""}`} aria-labelledby={`trk-sec-${channel}`}>
    <header>
      <span className="trk-sec-logo"><ChannelLogo channel={channel} size={20} /></span>
      <h3 id={`trk-sec-${channel}`}>{CHANNEL_NAMES[channel]}</h3>
      <span className={`trk-pill is-${cell.state}`}>{state}</span>
    </header>
    {cell.state === "none" ? <p>{cell.detail}</p> : <>
      {!cell.edit && <p>{cell.detail}</p>}
      {cell.edit && <PixelEditor key={`${site.id}-${channel}-${cell.edit.pixelId ?? ""}`} storefrontId={cell.edit.storefrontId} channel={cell.edit.channel} pixelId={cell.edit.pixelId} />}
      {cell.href && !cell.edit && (cell.external
        ? <a className="button secondary small trk-sec-link" href={cell.href} target="_blank" rel="noopener noreferrer">{linkLabel(cell.href)} <ArrowUpRight size={14} aria-hidden="true" /></a>
        : <Link className="button secondary small trk-sec-link" href={cell.href}>{linkLabel(cell.href)}</Link>)}
    </>}
  </section>;
}

/** The side drawer: every channel for one place, editable without leaving the list. */
export function TrackingDrawer({ site, channel, open, onOpenChange }: { site: TrackedSite | null; channel: ChannelKey | null; open: boolean; onOpenChange: (open: boolean) => void }) {
  return <DialogPrimitive.Root open={open && !!site} onOpenChange={onOpenChange}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop className="trk-drawer-backdrop" />
      <DialogPrimitive.Popup className="trk-drawer" aria-describedby={undefined}>
        {site && <>
          <header className="trk-drawer-head">
            <span className="trk-site-icon" aria-hidden="true">{site.kind === "storefront" ? <LayoutGrid size={18} /> : <Store size={18} />}</span>
            <div>
              <DialogPrimitive.Title className="trk-drawer-title">{site.name}</DialogPrimitive.Title>
              <p>{site.kind === "storefront" ? "Storefront" : "Single product"} · {site.published ? "Live" : "Draft"} · {site.code}</p>
            </div>
            <DialogPrimitive.Close className="trk-drawer-close" aria-label="Close"><X size={18} aria-hidden="true" /></DialogPrimitive.Close>
          </header>
          <div className="trk-drawer-body">
            {TRACKING_KEYS.map((key) => <Section key={key} site={site} channel={key} cell={site.channels[key]} focused={channel === key} />)}
          </div>
          <footer className="trk-drawer-foot">
            <Link className="button secondary" href={site.kind === "storefront" ? `/admin/site/${site.id}` : `/admin/products/${site.id}`}>{site.kind === "storefront" ? "Open storefront editor" : "Open store editor"}</Link>
          </footer>
        </>}
      </DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>;
}
