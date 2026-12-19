"use client";
import { useState } from "react";
import { BadgeDollarSign, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
export type Partner = { email: string; note: string; created_at: string };
export function PartnerPlanAdmin({ initial }: { initial: Partner[] }) {
  const [partners, setPartners] = useState(initial),
    [email, setEmail] = useState(""),
    [note, setNote] = useState(""),
    [pending, setPending] = useState(false),
    [error, setError] = useState("");
  async function send(method: "POST" | "DELETE", body: object) {
    setPending(true);
    setError("");
    try {
      const r = await fetch("/api/platform/partners", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
        data = await r.json();
      if (!r.ok) throw Error(data.error || "Could not save.");
      setPartners(data.partners);
      if (method === "POST") { setEmail(""); setNote(""); }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="platform-feature-history" aria-labelledby="partner-heading">
      <header>
        <div>
          <span className="eyebrow">SPECIAL PRICING</span>
          <h2 id="partner-heading"><BadgeDollarSign size={20} />Partner price · $0.50/month</h2>
        </div>
      </header>
      <p className="platform-history-empty">
        Accounts listed here see a Partner card on their Billing page: the Grow plan, with everything in Launch, for $0.50 a month. Other plans are unchanged. Add the email they sign in with; it takes effect immediately and applies at their next checkout.
      </p>
      <form className="partner-form" onSubmit={(e) => { e.preventDefault(); void send("POST", { email, note }); }}>
        <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Account email" aria-label="Account email" disabled={pending} />
        <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Note (optional)" aria-label="Note" disabled={pending} />
        <Button type="submit" className="action-btn is-primary" disabled={pending || !email.trim()}><UserPlus size={15} />Add partner</Button>
      </form>
      {error && <p role="alert" className="form-error">{error}</p>}
      {partners.length > 0 && (
        <div className="platform-history-list">
          {partners.map((p) => (
            <article key={p.email}>
              <span className="is-on">Partner</span>
              <div><strong>{p.email}</strong>{p.note && <p>{p.note}</p>}</div>
              <Button type="button" variant="outline" className="action-btn is-danger" disabled={pending} aria-label={`Remove ${p.email}`} onClick={() => void send("DELETE", { email: p.email })}><Trash2 size={15} />Remove</Button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
