"use client";

import { useRef } from "react";
import Link from "next/link";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { ExternalLink, LayoutGrid, Store, X } from "lucide-react";
import type { ChannelKey, TrackedSite } from "@/lib/ads-tracking";
import { monaSans } from "@/app/studio-fonts";
import { ChannelSections } from "./channel-sections";

/** The side drawer: every channel for one place, editable without leaving the list. */
export function TrackingDrawer({ site, channel, open, onOpenChange }: { site: TrackedSite | null; channel: ChannelKey | null; open: boolean; onOpenChange: (open: boolean) => void }) {
  const popup = useRef<HTMLDivElement>(null);
  return <DialogPrimitive.Root open={open && !!site} onOpenChange={onOpenChange}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop className="trk-drawer-backdrop" />
      <DialogPrimitive.Popup ref={popup} initialFocus={popup} className={`${monaSans.variable} trk-drawer`} aria-describedby={undefined}>
        {site && <>
          <header className="trk-drawer-head">
            <span className="trk-site-icon" aria-hidden="true">{site.kind === "storefront" ? <LayoutGrid size={18} /> : <Store size={18} />}</span>
            <div>
              <DialogPrimitive.Title className="trk-drawer-title">{site.name}</DialogPrimitive.Title>
              <p>{site.kind === "storefront" ? "Storefront" : "Single product"} · {site.published ? "Live" : "Draft"} · {site.code}</p>
              <a href={site.url} target="_blank" rel="noopener noreferrer"><span>{site.url.replace(/^https?:\/\//, "")}</span><ExternalLink size={12} aria-hidden="true" /></a>
            </div>
            <DialogPrimitive.Close className="trk-drawer-close" aria-label="Close"><X size={18} aria-hidden="true" /></DialogPrimitive.Close>
          </header>
          <div className="trk-drawer-body">
            <ChannelSections site={site} channel={channel} />
          </div>
          <footer className="trk-drawer-foot">
            <Link className="button secondary" href={site.kind === "storefront" ? `/admin/site/${site.id}` : `/admin/products/${site.id}`}>{site.kind === "storefront" ? "Open storefront editor" : "Open store editor"}</Link>
          </footer>
        </>}
      </DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>;
}
