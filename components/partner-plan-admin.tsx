"use client";
import { useState } from "react";
import { BadgeDollarSign, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@/components/ui/alert-dialog";
export type Partner = { email: string; note: string; created_at: string };
export function PartnerPlanAdmin({ initial }: { initial: Partner[] }) {
  const [partners, setPartners] = useState(initial),
    [email, setEmail] = useState(""),
    [note, setNote] = useState(""),
    [removing, setRemoving] = useState<string | null>(null),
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
      else setRemoving(null);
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
      {error && !removing && <p role="alert" className="form-error">{error}</p>}
      {partners.length > 0 && (
        <div className="platform-history-list">
          {partners.map((p) => (
            <article key={p.email}>
              <span className="is-on">Partner</span>
              <div><strong>{p.email}</strong>{p.note && <p>{p.note}</p>}</div>
              <Button type="button" variant="outline" size="icon" className="action-btn is-danger partner-remove" disabled={pending} aria-label={`Remove partner price for ${p.email}`} onClick={() => { setError(""); setRemoving(p.email); }}><Trash2 size={16} aria-hidden="true" /></Button>
            </article>
          ))}
        </div>
      )}
      <AlertDialog open={removing !== null} onOpenChange={(open) => { if (!open && !pending) setRemoving(null); }}>
        <AlertDialogContent positioning="viewport" className="confirm-dialog partner-confirm">
          <AlertDialogTitle>Remove partner pricing?</AlertDialogTitle>
          <AlertDialogDescription>{removing} will lose access to partner pricing at their next checkout.</AlertDialogDescription>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="partner-confirm-actions">
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <Button variant="destructive" disabled={pending || !removing} onClick={() => { if (removing) void send("DELETE", { email: removing }); }}>
              {pending ? "Removing?" : "Remove partner pricing"}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
