"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Check, RefreshCw, Unplug } from "lucide-react";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { STRIPE_COUNTRIES } from "@/lib/stripe-countries";

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
const countries = STRIPE_COUNTRIES.map(value => ({ value, label: regionNames.of(value) ?? value })).sort((a, b) => a.label.localeCompare(b.label));

export type PaymentSettingsProps = {
  enabled: boolean; configured: boolean; livemode: boolean;
  connection: { accountId: string; status: "connected" | "restricted" | "disconnected"; country: string | null; requirementsCount: number } | null;
  result?: string;
  legacyAccount?: boolean;
  businessCountry?: string;
  /** Guessed from the visitor's location, so the button works on the first click. */
  suggestedCountry?: string;
  /** Show "I already have a Stripe account" (Connect OAuth). Hidden until a client ID is configured. */
  oauthAvailable?: boolean;
};
export function PaymentSettings({ enabled, configured, livemode, connection, result, legacyAccount = true, businessCountry, suggestedCountry, oauthAvailable = false }: PaymentSettingsProps) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [country, setCountry] = useState(businessCountry ?? suggestedCountry ?? "");
  const [changed, setChanged] = useState(false);
  const connected = connection?.status === "connected";
  async function action(name: string) {
    setPending(name); setError("");
    try {
      const response = await fetch(`/api/admin/payments/stripe/${name}`, { method: "POST", ...(name === "start" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ country: businessCountry ?? country }) } : {}) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update payment settings.");
      if (name === "start" || name === "start-oauth") { window.location.assign(data.url); return; }
      setConfirmDisconnect(false); router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Please try again."); if (name === "start" || name === "start-oauth") router.refresh(); }
    finally { setPending(null); }
  }
  return <section className="workspace-panel form-panel settings-form payment-settings" aria-labelledby="payment-heading">
    <div className="payment-heading"><div><span className="eyebrow">WHERE YOUR SALES LAND</span><h2 id="payment-heading">Payments</h2></div><span className="payment-mode">{livemode ? "Live payments" : "Test payments"}</span></div>
    <div className="payment-provider"><span className="payment-icon" aria-hidden="true"><Image src="/brand/stripe/wordmark-white.svg" alt="" width={55} height={23} unoptimized /></span><div><h3>Stripe</h3><p className="muted">Secure checkout. Payments to your own account.</p></div><span className={`payment-status ${connected ? "is-connected" : connection?.status === "restricted" ? "is-restricted" : ""}`}>{connection ? (connected ? "Connected" : connection.status === "restricted" ? "Action required" : "Disconnected") : legacyAccount ? "Current account" : "Not connected"}</span></div>
    {connection ? <><p className="payment-detail">{connection.accountId}{connection.country ? ` · ${connection.country}` : ""}</p><p className="muted">{connected ? "Your connected account receives new sales. Manage payouts, refunds, and disputes in Stripe." : connection.status === "disconnected" ? "New checkouts are paused. Reconnect Stripe to accept payments again. Existing orders remain available." : "Finish your Stripe account setup before accepting payments."}</p>{connection.requirementsCount > 0 && <p className="muted">Stripe needs {connection.requirementsCount} account {connection.requirementsCount === 1 ? "detail" : "details"}. Open Stripe to review them.</p>}</> : <p className="muted">{legacyAccount ? "Your store uses its current Stripe account. Connect a merchant account to receive sales there." : "Connect Stripe to receive customer payments directly into your account."}</p>}
    <div className="stripe-country"><label id="stripe-country-label">Business country</label><Select items={countries} value={businessCountry ?? country} onValueChange={value => { setCountry(value ?? ""); setChanged(true); }} disabled={!!businessCountry || !!pending || !enabled || !configured}><SelectTrigger aria-labelledby="stripe-country-label" className="stripe-country-trigger"><SelectValue placeholder="Choose your business country" /></SelectTrigger><SelectContent>{countries.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent></Select><p className="muted payment-note">{businessCountry ? "Saved for this Stripe account. Stripe manages verification and payouts." : suggestedCountry && !changed ? "Chosen from your location. Not right? Change it before you connect: it can't be changed once Stripe setup starts." : "Choose where your business is based. Stripe confirms eligibility during setup."}</p></div>
    {result && <p role="status" className={result === "failed" ? "form-error" : "save-success"}>{result === "failed" ? "The connection could not be completed. Please try again." : result === "cancelled" ? "Connection cancelled. Your payment settings have not changed." : connection?.status === "restricted" ? "Account linked. Finish its setup in Stripe to accept payments." : connected ? <><Check size={16} />Your Stripe account is connected.</> : "Stripe setup returned. Continue setup to verify your account."}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="payment-actions"><Button type="button" className="button primary stripe-connect-button" disabled={!!pending || !enabled || !configured || !(businessCountry ?? country)} onClick={() => action("start")}><Image className="stripe-button-mark" src="/brand/stripe/wordmark-white.svg" alt="" width={34} height={14} unoptimized aria-hidden="true" /><span>{pending === "start" || pending === "start-oauth" ? "Opening Stripe…" : connection?.status === "restricted" ? "Continue Stripe setup" : connection ? "Reconnect Stripe" : "Connect Stripe"}</span><ArrowUpRight size={16} aria-hidden="true" /></Button>{oauthAvailable && enabled && configured && connection?.status !== "connected" && <Button type="button" variant="outline" className="button secondary" disabled={!!pending} onClick={() => action("start-oauth")}>I already have a Stripe account</Button>}{connection && connection.status !== "disconnected" && <><Button type="button" variant="outline" className="button secondary" disabled={!!pending || !enabled} onClick={() => action("refresh")}><RefreshCw size={15} />{pending === "refresh" ? "Checking…" : "Check status"}</Button><a className="text-link" href={livemode ? "https://dashboard.stripe.com" : "https://dashboard.stripe.com/test/dashboard"} target="_blank" rel="noopener noreferrer">Open Stripe <ArrowUpRight size={14} /></a></>}</div>
    {(!enabled || !configured) && <p className="muted payment-note">Account linking will be available once the store’s Stripe connection setup is complete.</p>}
    {connection && connection.status !== "disconnected" && enabled && <div className="payment-disconnect">{confirmDisconnect ? <div className="payment-disconnect-confirm" role="group" aria-label="Confirm Stripe disconnection"><p>Disconnect Stripe? New checkouts will pause. Your Stripe account stays open and existing orders remain available.</p><div className="payment-disconnect-actions"><Button type="button" variant="destructive" className="button payment-danger" disabled={!!pending} onClick={() => action("disconnect")}>{pending === "disconnect" ? "Disconnecting…" : "Yes, disconnect"}</Button><Button type="button" variant="outline" className="button secondary" disabled={!!pending} onClick={() => setConfirmDisconnect(false)}>Keep connected</Button></div></div> : <Button type="button" variant="outline" className="button secondary payment-disconnect-trigger" disabled={!!pending} onClick={() => setConfirmDisconnect(true)}><Unplug size={15} aria-hidden="true" />Disconnect Stripe</Button>}</div>}
    <p className="muted payment-note">PayPal connections are planned for a future release.</p>
  </section>;
}
