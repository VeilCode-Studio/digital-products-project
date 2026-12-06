"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Landmark } from "lucide-react";
import { Switch } from "@/components/ui/switch";

export type TaxSettingsProps = {
  collect: boolean;
  /** Stripe Tax's state on the store's account; null before Stripe is connected. */
  stripe: { ready: boolean; missing: string[]; livemode: boolean; storedPrices: boolean } | null;
};

const MISSING: Record<string, string> = { head_office: "your business address" };

/** Settings > Tax: collect sales tax and VAT at checkout through Stripe Tax (lib/tax.ts). */
export function TaxSettings({ collect, stripe }: TaxSettingsProps) {
  const router = useRouter();
  const [on, setOn] = useState(collect);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const dashboard = `https://dashboard.stripe.com/${stripe?.livemode === false ? "test/" : ""}tax`;
  async function change(next: boolean) {
    setPending(true); setError(""); setOn(next);
    try {
      const response = await fetch("/api/admin/settings/tax", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ collect: next }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save the tax setting.");
      router.refresh();
    } catch (cause) {
      setOn(!next);
      setError(cause instanceof Error ? cause.message : "Please try again.");
    } finally { setPending(false); }
  }
  const missing = (stripe?.missing ?? []).map((field) => MISSING[field] ?? field.replace(/_/g, " "));
  return <section className="workspace-panel form-panel settings-form tax-settings" aria-labelledby="tax-heading">
    <div className="settings-section-heading">
      <span className="settings-section-icon" aria-hidden="true"><Landmark size={20} strokeWidth={1.7} /></span>
      <div><h2 id="tax-heading">Sales tax and VAT</h2><p className="muted">Stripe Tax works out what&apos;s due from the shopper&apos;s address and adds it at checkout, only where you&apos;re registered to collect.</p></div>
    </div>
    <div className="tax-toggle">
      <div>
        <label htmlFor="collect-tax">Collect tax at checkout</label>
        <p className="muted">{!stripe ? "Connect Stripe first." : stripe.ready ? "Stripe Tax is on for your Stripe account." : `Turn on Stripe Tax in Stripe${missing.length ? `: add ${missing.join(", ")}` : ""}.`}</p>
      </div>
      <Switch id="collect-tax" checked={on} disabled={pending || (!on && !stripe?.ready)} onCheckedChange={(next) => change(next)} aria-describedby="tax-note" />
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {on && stripe?.ready && !stripe.storedPrices && <p className="muted tax-note">Digital products check out without tax until you set a default tax behavior in Stripe Tax (prices including or excluding tax).</p>}
    <p className="muted tax-note" id="tax-note">Prices show before tax and the shopper sees the tax at checkout. Stripe charges a small fee for each taxed sale, and you file and pay the tax yourself. Each order shows the tax collected.</p>
    {stripe && <a className="text-link" href={dashboard} target="_blank" rel="noopener noreferrer">Stripe Tax settings <ArrowUpRight size={14} aria-hidden="true" /></a>}
  </section>;
}
