"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fullDay, type RenewalQuote } from "@/lib/domain-renewal-rules";

const usd = (amount: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount);
async function post(body: object) {
  const response = await fetch("/api/admin/domain-purchases", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Please try again.");
  return result;
}

/** Renewing a domain bought here: today's price and the new date, then Stripe. Mounted only while it's open. */
export function DomainRenewalDialog({ hostname, sandbox, onClose }: { hostname: string; sandbox: boolean; onClose: () => void }) {
  const [quote, setQuote] = useState<RenewalQuote | null>(null), [error, setError] = useState("");
  const [consent, setConsent] = useState(false), [pending, setPending] = useState(false), [attempt, setAttempt] = useState(0);
  const [requestId] = useState(() => crypto.randomUUID());
  useEffect(() => {
    let gone = false;
    post({ action: "renewal_quote", hostname }).then((data) => { if (!gone) setQuote(data); }, (failure: Error) => { if (!gone) setError(failure.message); });
    return () => { gone = true; };
  }, [hostname, attempt]);
  const retry = () => { setError(""); setQuote(null); setAttempt(attempt + 1); };
  async function pay() {
    if (!quote || !consent || pending) return;
    setPending(true); setError("");
    try {
      const result = await post({ action: "renew", requestId, hostname, expectedPrice: quote.price, expectedYears: quote.years, expectedExpiry: quote.expires, acceptTerms: true });
      window.location.assign(result.url || `/admin/domains?purchase=${encodeURIComponent(result.purchaseId)}`);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Please try again."); setPending(false); }
  }
  return <Dialog open onOpenChange={(next) => { if (!next && !pending) onClose(); }}>
    <DialogContent className="domain-purchase-dialog" overlayClassName="domain-purchase-overlay">
      <DialogHeader className="domain-purchase-heading">
        <span className="domain-purchase-badge">{sandbox ? "Sandbox renewal" : "Domain renewal"}</span>
        <DialogTitle>Renew {hostname}</DialogTitle>
        <DialogDescription>{sandbox ? "A test payment and a simulated renewal. No real money moves." : "Check the price and the new date, then pay securely through Stripe."}</DialogDescription>
      </DialogHeader>
      <form className="domain-purchase-form" aria-busy={pending || (!quote && !error)} onSubmit={(event) => { event.preventDefault(); void pay(); }}>
        {quote ? <>
          <dl className="domain-purchase-prices domain-registration-quote">
            <div><dt>{quote.years}-year renewal</dt><dd>{usd(quote.price)}</dd></div>
            <div><dt>Current end date</dt><dd>{fullDay(quote.expires)}</dd></div>
            <div><dt>New end date</dt><dd>{fullDay(quote.until)}</dd></div>
          </dl>
          <label className="domain-purchase-renew"><Checkbox checked={consent} disabled={pending} onCheckedChange={(value) => setConsent(value === true)} /><span><strong>I authorize this renewal.</strong><span>Your card is charged only once the domain is renewed. If that fails, you aren&apos;t charged. Renewals are non-refundable.</span></span></label>
        </> : !error && <p className="domain-registration-note" role="status">Checking today&apos;s price…</p>}
        {error && <p className="domain-purchase-error" role="alert">{error}</p>}
        <DialogFooter className="domain-purchase-footer">
          <Button type="button" className="button secondary" disabled={pending} onClick={onClose}>Not now</Button>
          {error ? <Button type="button" className="button" disabled={pending} onClick={retry}>Check again</Button>
            : <Button type="submit" className="button" disabled={!quote || !consent || pending}>{pending ? "Preparing checkout…" : quote ? `Continue to payment · ${usd(quote.price)}` : "Continue to payment"}</Button>}
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
