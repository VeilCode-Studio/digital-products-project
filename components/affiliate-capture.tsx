"use client";
import { useEffect } from "react";

/** Remembers the creator when any page is opened with ?via=<code> (lib/affiliates.ts). Renders nothing. */
export function AffiliateCapture() {
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("via");
    if (!code || code.length > 40) return;
    fetch("/api/via", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }), keepalive: true }).catch(() => {});
  }, []);
  return null;
}
