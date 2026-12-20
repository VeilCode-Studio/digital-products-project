import Link from "next/link";
import { ArrowRight, Landmark } from "lucide-react";

export type TaxSettingsProps = {
  collect: boolean;
  /** Stripe Tax's state on the store's account; null before Stripe is connected. */
  stripe: { ready: boolean; missing: string[]; livemode: boolean; storedPrices: boolean } | null;
};

/** Store settings: where tax stands, with the full setup on its own page (/admin/tax). */
export function TaxSettings({ collect, stripe }: TaxSettingsProps) {
  const status = !stripe ? "Connect Stripe first." : collect && stripe.ready ? "Tax is added at checkout where you're registered." : "Not collecting tax yet.";
  return <section className="workspace-panel form-panel settings-form tax-settings" aria-labelledby="tax-heading">
    <div className="settings-section-heading">
      <span className="settings-section-icon" aria-hidden="true"><Landmark size={20} strokeWidth={1.7} /></span>
      <div><h2 id="tax-heading">Sales tax and VAT</h2><p className="muted">You&apos;re the seller: PodStore adds tax at checkout only where you&apos;re registered, warns you near a threshold and gives you a report to file.</p></div>
    </div>
    <div className="tax-toggle">
      <div><strong className="tax-status">{status}</strong></div>
      <Link className="button secondary" href="/admin/tax">Manage sales tax <ArrowRight size={15} aria-hidden="true" /></Link>
    </div>
  </section>;
}
