"use client";
import { useEffect, useRef } from "react";
import { OPT_OUT_COOKIE } from "@/lib/tiktok-pixel";
import type { PinterestLineItem, PinterestTagEvent } from "@/lib/pinterest-tag";

// Storefront pieces of the Pinterest app: tag events and the Save button. The tag itself is loaded by the
// shop layout (lib/pinterest-tag.ts) only when the storefront has a tag id and the shopper hasn't opted out.

type Pintrk = (command: "track", event: string, data?: Record<string, unknown>) => void;
declare global {
  interface Window { pintrk?: Pintrk; __stPinPending?: [string, Record<string, unknown> | undefined][]; __stPinReady?: boolean }
}

const optedOutNow = () =>
  navigator.globalPrivacyControl === true || new RegExp(`(?:^|; )${OPT_OUT_COOKIE}=1`).test(document.cookie);

/** Reports one event; queues it until the tag loads, and does nothing when the shopper opted out. */
export function trackPinterest(event: PinterestTagEvent, data?: Record<string, unknown>) {
  if (typeof window === "undefined" || optedOutNow()) return;
  if (window.pintrk && window.__stPinReady) window.pintrk("track", event, data);
  else if ((window.__stPinPending ??= []).length < 20) window.__stPinPending.push([event, data]);
}

export function pinterestCartData(lines: PinterestLineItem[], currency: string) {
  return {
    value: Math.round(lines.reduce((sum, l) => sum + (l.product_price ?? 0) * (l.product_quantity ?? 1), 0) * 100) / 100,
    order_quantity: lines.reduce((sum, l) => sum + (l.product_quantity ?? 1), 0),
    currency: currency.toUpperCase(),
    line_items: lines,
  };
}

/** Fires one event when the page shows (the thank-you page's checkout, with the server's event id). */
export function PinterestEvent({ event, data }: { event: PinterestTagEvent; data: Record<string, unknown> }) {
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    trackPinterest(event, data);
  }, [event, data]);
  return null;
}

/**
 * Pinterest's Save button as a plain link to Pinterest's save page: no third-party script, so it costs the
 * page nothing and tells Pinterest nothing until the shopper presses it.
 */
export function PinterestSave({ url, media, description }: { url: string; media: string; description: string }) {
  const href = `https://www.pinterest.com/pin/create/button/?${new URLSearchParams({ url, media, description: description.slice(0, 480) })}`;
  return (
    <a className="st-pin-save" href={href} target="_blank" rel="noopener noreferrer nofollow" aria-label="Save to Pinterest (opens Pinterest)">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
        <path fill="currentColor" d="M12 2a10 10 0 0 0-3.64 19.31c-.09-.78-.17-1.98.03-2.83l1.18-5s-.3-.6-.3-1.49c0-1.4.81-2.44 1.82-2.44.86 0 1.27.64 1.27 1.42 0 .86-.55 2.15-.83 3.34-.24 1 .5 1.81 1.48 1.81 1.78 0 3.15-1.88 3.15-4.59 0-2.4-1.73-4.08-4.19-4.08-2.85 0-4.53 2.14-4.53 4.36 0 .86.33 1.79.75 2.29a.3.3 0 0 1 .07.29l-.28 1.13c-.04.18-.15.22-.34.13-1.25-.58-2.03-2.41-2.03-3.88 0-3.16 2.3-6.06 6.62-6.06 3.47 0 6.17 2.48 6.17 5.79 0 3.45-2.18 6.23-5.2 6.23-1.02 0-1.97-.53-2.3-1.15l-.63 2.38c-.23.87-.84 1.96-1.25 2.63A10 10 0 1 0 12 2Z" />
      </svg>
      <span>Save</span>
    </a>
  );
}
