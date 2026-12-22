"use client";
import { useState } from "react";
import { Gift, Lock, Mail } from "lucide-react";
import type { StoreSite } from "@/lib/store-site";

const money = (amount: number, currency: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: amount % 100 ? 2 : 0 }).format(amount / 100);

/** The storefront gift card page: choose an amount, say who it's for, pay at Stripe Checkout. */
export function GiftCardShop({ site, storeId, sent = false, preview = false }: { site: StoreSite; storeId: string; sent?: boolean; preview?: boolean }) {
  const settings = site.giftCards!;
  const [amount, setAmount] = useState(settings.amounts[Math.min(1, settings.amounts.length - 1)] ?? settings.amounts[0]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  if (sent)
    return (
      <main className="catalog-giftcard">
        <section className="catalog-giftcard-done" role="status">
          <Mail size={34} aria-hidden="true" />
          <h1>Your gift card is on its way.</h1>
          <p>As soon as your payment is confirmed, we email the code and your message to the person you chose. Your receipt comes from Stripe.</p>
        </section>
      </main>
    );
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (preview || pending) return;
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/gift-cards/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId, storefrontId: site.id, amount,
          recipientName: form.get("recipientName"), recipientEmail: form.get("recipientEmail"),
          senderName: form.get("senderName"), message: form.get("message"),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.url) throw new Error(data.error || "Checkout couldn't open. Please try again.");
      window.location.assign(data.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
      setPending(false);
    }
  }
  return (
    <main className="catalog-giftcard">
      <section className="catalog-giftcard-card" aria-hidden="true">
        <div className="catalog-giftcard-card-heading">
          <span>{site.name}</span>
          <Gift size={26} />
        </div>
        <div className="catalog-giftcard-card-value">
          <small>Digital gift card</small>
          <strong>{money(amount, settings.currency)}</strong>
        </div>
      </section>
      <section className="catalog-giftcard-form">
        <span className="catalog-eyebrow">{site.name}</span>
        <h1>Give a gift card</h1>
        <p>They choose what they love. The code arrives by email with your message, and anything they don&apos;t spend stays on the card for next time.</p>
        <form onSubmit={submit}>
          <fieldset className="catalog-giftcard-amounts">
            <legend>Amount</legend>
            <div>
              {settings.amounts.map((a) => (
                <button key={a} type="button" aria-pressed={a === amount} className={a === amount ? "is-on" : undefined} onClick={() => setAmount(a)}>
                  {money(a, settings.currency)}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="catalog-giftcard-row">
            <label>
              Their name
              <input name="recipientName" maxLength={80} autoComplete="off" placeholder="Alex" />
            </label>
            <label>
              Their email
              <input name="recipientEmail" type="email" required maxLength={254} autoComplete="off" placeholder="alex@example.com" />
            </label>
          </div>
          <label>
            Your name
            <input name="senderName" maxLength={80} autoComplete="name" placeholder="So they know who it's from" />
          </label>
          <label>
            <span>Message <small>(optional)</small></span>
            <textarea name="message" maxLength={500} rows={3} placeholder="Happy birthday!" />
          </label>
          {error && <p className="catalog-drawer-alert" role="alert">{error}</p>}
          <button type="submit" className="catalog-button catalog-button-block" disabled={pending || preview}>
            <Lock size={16} aria-hidden="true" />
            {pending ? "Opening secure checkout…" : `Buy a ${money(amount, settings.currency)} gift card`}
          </button>
          <small className="catalog-cart-note">Secure payment by Stripe. Gift cards apply to products, not shipping.</small>
        </form>
      </section>
    </main>
  );
}
