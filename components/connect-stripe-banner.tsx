"use client";
import { useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";

const COPY = {
  none: { text: "Connect Stripe to start getting paid. It takes a couple of minutes, in one step.", button: "Connect Stripe" },
  restricted: { text: "Your Stripe account needs a few more details before it can accept payments.", button: "Continue Stripe setup" },
  disconnected: { text: "Stripe is disconnected, so new checkouts are paused.", button: "Reconnect Stripe" },
} as const;

/**
 * One button, on every admin page, until Stripe is connected. With the business country known (saved, or
 * guessed from the visitor's location) it goes straight to Stripe; without it, to the Payments settings
 * where the country is chosen.
 */
export function ConnectStripeBanner({ status, country }: { status: keyof typeof COPY; country?: string }) {
  const pathname = usePathname();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  // Settings and the setup guide already hold this button.
  if (pathname.startsWith("/admin/settings") || pathname.startsWith("/admin/setup")) return null;
  const copy = COPY[status];

  async function connect() {
    setPending(true); setError("");
    try {
      const response = await fetch("/api/admin/payments/stripe/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ country }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data.url !== "string") throw new Error(data.error || "Could not open Stripe. Please try again.");
      window.location.assign(data.url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Please try again.");
      setPending(false);
    }
  }

  return <div className="workspace-billing-notice" role="region" aria-label="Payments">
    <span>{copy.text}</span>
    {country || status !== "none"
      ? <Button type="button" className="button primary small" disabled={pending} onClick={connect}>{pending ? "Opening Stripe…" : copy.button}<ArrowUpRight size={15} aria-hidden="true" /></Button>
      : <Link href="/admin/settings#payment-heading">{copy.button} ↗</Link>}
    {error && <span className="form-error" role="alert">{error}</span>}
  </div>;
}
