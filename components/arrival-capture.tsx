"use client";
import { useEffect } from "react";
import { ARRIVAL_COOKIE, ARRIVAL_MAX_AGE, arrivalFrom } from "@/lib/arrival";

/**
 * Remembers where a shopper arrived from (lib/arrival.ts) when a storefront page is opened from a link, an ad or
 * another site. The latest such arrival wins; a direct visit or a move inside the store keeps the one before.
 */
export function ArrivalCapture() {
  useEffect(() => {
    const path = window.location.pathname;
    if (/^\/(admin|api|oauth|login|signup|auth)(\/|$)/.test(path)) return;
    const arrival = arrivalFrom(window.location.search, document.referrer, window.location.hostname);
    if (!arrival) return;
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${ARRIVAL_COOKIE}=${encodeURIComponent(JSON.stringify(arrival))}; Max-Age=${ARRIVAL_MAX_AGE}; Path=/; SameSite=Lax${secure}`;
  }, []);
  return null;
}
