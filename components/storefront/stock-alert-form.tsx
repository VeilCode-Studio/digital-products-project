"use client";
import { useId, useState } from "react";
import { BellRing, Check } from "lucide-react";

/** "Email me when it's back" under a sold-out option (Back-in-stock alerts app, lib/stock-alerts.ts). */
export function StockAlertForm({ storeId, productId, variantId, label }: { storeId: string; productId: string; variantId: string; label: string }) {
  const id = useId();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState("");
  // A new option starts a new request.
  const [forVariant, setForVariant] = useState(variantId);
  if (forVariant !== variantId) { setForVariant(variantId); setState("idle"); setError(""); }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === "sending") return;
    setState("sending"); setError("");
    const website = new FormData(event.currentTarget).get("website");
    try {
      const response = await fetch("/api/stock-alerts", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storeId, productId, variantId, email, website }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "That didn't go through. Please try again.");
      setState("done");
    } catch (cause) {
      setState("idle");
      setError(cause instanceof Error ? cause.message : "That didn't go through. Please try again.");
    }
  }

  if (state === "done") return <p className="st-stock-alert is-done" role="status"><Check size={16} aria-hidden />We&apos;ll email you once when {label || "it"} is back.</p>;
  return <form className="st-stock-alert" onSubmit={submit} noValidate>
    <label htmlFor={`${id}-email`}><BellRing size={16} aria-hidden />Email me when it&apos;s back</label>
    <div className="st-stock-alert-row">
      <input id={`${id}-email`} type="email" autoComplete="email" inputMode="email" required placeholder="you@example.com" value={email} onChange={(event) => setEmail(event.target.value)} aria-invalid={!!error || undefined} aria-describedby={`${id}-note`} />
      <button type="submit" className="st-button" disabled={state === "sending" || !email.trim()}>{state === "sending" ? "Saving…" : "Notify me"}</button>
    </div>
    {/* People never see this; bots fill it in. */}
    <input type="text" name="website" tabIndex={-1} autoComplete="off" className="st-stock-alert-trap" aria-hidden="true" />
    {error ? <p className="st-error" role="alert">{error}</p> : <p className="st-stock-alert-note" id={`${id}-note`}>One email when it&apos;s restocked. Nothing else.</p>}
  </form>;
}
