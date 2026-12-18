"use client";
import { useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";

const COPY = {
  none: { text: "Connect Stripe to start getting paid.", button: "Connect Stripe" },
  restricted: { text: "Your Stripe account needs a few more details before it can accept payments.", button: "Continue Stripe setup" },
  disconnected: { text: "Stripe is disconnected, so new checkouts are paused.", button: "Reconnect Stripe" },
} as const;

/**
 * Send merchants to Stripe directly when account selection or a known country makes that possible.
 */
export function ConnectStripeBanner({ status, country, oauthAvailable }: { status: keyof typeof COPY; country?: string; oauthAvailable: boolean }) {
  const pathname = usePathname();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  // Settings and the setup guide already hold this button.
  if (pathname.startsWith("/admin/settings") || pathname.startsWith("/admin/setup")) return null;
  const copy = COPY[status];
  const button = status === "none" && !oauthAvailable ? "Set up a new Stripe account" : copy.button;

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
    <span>{status === "none" && oauthAvailable ? "Connect an existing Stripe business or create an account on Stripe." : copy.text}</span>
    {oauthAvailable || country || status !== "none"
      ? <Button type="button" className="button primary small" disabled={pending} onClick={connect}>{pending ? "Opening Stripe…" : button}<ArrowUpRight size={15} aria-hidden="true" /></Button>
      : <Link href="/admin/settings#payment-heading">{button} ↗</Link>}
    {error && <span className="form-error" role="alert">{error}</span>}
  </div>;
}
