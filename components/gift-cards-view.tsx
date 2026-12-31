"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Copy, Gift, Plus } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatMoney } from "@/lib/store-config";
import type { GiftCard } from "@/lib/gift-cards";

const CURRENCIES = [{ value: "usd", label: "USD ($)" }, { value: "gbp", label: "GBP (£)" }];
const day = (value: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));
const STATUS: Record<GiftCard["status"], string> = { pending: "Waiting for payment", active: "Live", used: "Fully spent", disabled: "Switched off" };

async function call(body: Record<string, unknown>) {
  const response = await fetch("/api/admin/gift-cards", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

/** The Gift cards page (/admin/gift-cards): issue a card yourself, and see every card's balance. */
export function GiftCardsView({ cards }: { cards: GiftCard[] }) {
  const router = useRouter();
  const [amount, setAmount] = useState("25");
  const [currency, setCurrency] = useState("usd");
  const [recipientName, setRecipientName] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [message, setMessage] = useState("");
  const [note, setNote] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const value = Number(amount);
  const amountProblem = !(value >= 1 && value <= 1000) ? "From 1 to 1,000." : null;
  const outstanding = cards.filter((c) => c.status === "active").reduce<Record<string, number>>((sum, c) => ({ ...sum, [c.currency]: (sum[c.currency] ?? 0) + c.balance }), {});
  const sold = cards.filter((c) => c.source === "purchase").length;

  const issue = async () => {
    setPending("issue"); setError("");
    try {
      const { card } = await call({ action: "issue", amount: value, currency, recipientName, recipientEmail, message, note });
      toast.success(`Gift card ${card.code} is ready`, { description: recipientEmail ? `Emailed to ${recipientEmail}.` : "Copy the code and send it however you like." });
      setRecipientName(""); setRecipientEmail(""); setMessage(""); setNote(""); router.refresh();
    } catch (failure) { setError((failure as Error).message); }
    setPending(null);
  };
  const toggle = async (card: GiftCard) => {
    setPending(card.id);
    try { await call({ action: "active", id: card.id, active: card.status !== "active" }); toast.success(card.status === "active" ? `${card.code} switched off` : `${card.code} is live again`); router.refresh(); }
    catch (failure) { toast.error((failure as Error).message); }
    setPending(null);
  };
  const copy = async (code: string) => {
    try { await navigator.clipboard.writeText(code); toast.success("Code copied", { description: code }); }
    catch { toast.error("Couldn't copy. Select the code and copy it instead."); }
  };

  return <>
    <div className="gift-summary">
      <div><span>Cards sold on your storefronts</span><strong>{sold}</strong></div>
      <div><span>Unspent balance, owed to shoppers</span><strong>{Object.keys(outstanding).length ? Object.entries(outstanding).map(([c, v]) => formatMoney(v, c)).join(" · ") : formatMoney(0, "usd")}</strong></div>
      <div><span>Turn on gift card sales</span><p>In the storefront studio, Products step: &ldquo;Sell gift cards&rdquo;.</p></div>
    </div>

    <section className="workspace-panel form-panel sl-create" aria-labelledby="gc-issue-title">
      <div className="sl-create-head"><h2 id="gc-issue-title">Issue a gift card</h2><p>For a giveaway, a prize, or to make up for a late order. It works like a bought card: one code, spent over as many orders as it takes.</p></div>
      <div className="sl-grid">
        <label className="sl-field">
          <span className="sl-label">Amount</span>
          <input type="number" inputMode="decimal" min={1} max={1000} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!!amountProblem} aria-describedby="gc-amount-help" />
          <small id="gc-amount-help" className={`sl-hint${amountProblem ? " is-error" : ""}`}>{amountProblem ?? "Applies to products, not shipping."}</small>
        </label>
        <div className="sl-field">
          <span className="sl-label" id="gc-currency-label">Currency</span>
          <Select items={CURRENCIES} value={currency} onValueChange={(next) => { if (next !== null) setCurrency(String(next)); }}>
            <SelectTrigger aria-labelledby="gc-currency-label" className="sl-trigger"><SelectValue /></SelectTrigger>
            <SelectContent>{CURRENCIES.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <label className="sl-field">
          <span className="sl-label">Their name <span className="optional">optional</span></span>
          <input value={recipientName} onChange={(e) => setRecipientName(e.target.value)} maxLength={80} />
        </label>
        <label className="sl-field">
          <span className="sl-label">Their email <span className="optional">optional</span></span>
          <input type="email" value={recipientEmail} onChange={(e) => setRecipientEmail(e.target.value)} maxLength={254} placeholder="We'll email them the code" />
        </label>
        <label className="sl-field sl-wide">
          <span className="sl-label">Message <span className="optional">optional</span></span>
          <input value={message} onChange={(e) => setMessage(e.target.value)} maxLength={500} placeholder="Thanks for being one of our first customers!" />
        </label>
        <label className="sl-field sl-wide">
          <span className="sl-label">Note for you <span className="optional">optional</span></span>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="e.g. Instagram giveaway, March" />
        </label>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="button" className="button primary" onClick={issue} disabled={!!amountProblem || pending === "issue"}>
        <Plus size={16} />{pending === "issue" ? "Creating…" : `Issue a ${formatMoney(Math.round(value * 100) || 0, currency)} gift card`}
      </button>
    </section>

    <section className="workspace-panel">
      <div className="panel-heading"><h2>Your gift cards <span className="count">{cards.length}</span></h2><span className="muted">Newest first</span></div>
      {cards.length ? <div className="table-scroll"><table className="sl-table">
        <thead><tr><th>Code</th><th>For</th><th>Balance</th><th>Status</th><th><span className="sl-sr">Actions</span></th></tr></thead>
        <tbody>{cards.map((c) => <tr key={c.id} className={c.status === "active" ? "" : "is-off"}>
          <td>
            {c.code && <button type="button" className="sl-copy" onClick={() => copy(c.code!)} title="Copy code"><span><b>{c.code}</b></span><Copy size={14} aria-hidden /></button>}
            <small>{c.source === "purchase" ? `Bought ${day(c.created_at)}` : `Issued ${day(c.created_at)}`}{c.note ? ` · ${c.note}` : ""}{c.livemode ? "" : " · Test mode"}</small>
          </td>
          <td><strong>{c.recipient_name || c.recipient_email || "—"}</strong><small>{c.recipient_name && c.recipient_email ? c.recipient_email : c.sender_name ? `From ${c.sender_name}` : ""}</small></td>
          <td><strong>{formatMoney(c.balance, c.currency)}</strong><small>of {formatMoney(c.initial_amount, c.currency)}</small></td>
          <td><strong>{STATUS[c.status]}</strong></td>
          <td className="sl-actions">
            {(c.status === "active" || c.status === "disabled") && <button type="button" className="button secondary small" disabled={pending === c.id} onClick={() => toggle(c)}>{c.status === "active" ? "Switch off" : "Turn on"}</button>}
          </td>
        </tr>)}</tbody>
      </table></div>
        : <div className="empty-state"><Gift size={28} /><h3>No gift cards yet.</h3><p>Turn on gift card sales in your storefront, or issue one above.</p></div>}
    </section>

    <div className="workspace-note"><Gift size={16} /><span>A gift card is a one-time code at Stripe Checkout. When part of it is spent, the same code is reissued for what&apos;s left, so the shopper never has to keep track of a new one. Money from a card you sold is owed until it&apos;s spent, so don&apos;t count it as profit yet. If you cancel and refund an order, what a card paid goes back on that card.</span></div>
  </>;
}
