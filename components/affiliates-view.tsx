"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Copy, HandCoins, Plus, UsersRound } from "lucide-react";
import { LinkChoiceSelect } from "@/components/link-choice-select";
import { readable, type LinkChoice } from "@/lib/link-choices";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { formatMoney } from "@/lib/store-config";
import type { AffiliateRow } from "@/lib/affiliates";
import { profitAsk, ProfitPanel, useProfitConfirm, type ProfitAnswer, type ProfitAsk } from "@/components/profit-check";

// Mirrors lib/short-link-rules.ts normalizeSlug, so the preview matches what gets saved.
const clean = (value: string) =>
  value.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/, "");

class HeldBack extends Error { constructor(readonly ask: ProfitAsk) { super(ask.message); } }
async function call(body: Record<string, unknown>) {
  const response = await fetch("/api/admin/affiliates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  const ask = profitAsk(response.status, data);
  if (ask) throw new HeldBack(ask);
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

/** The Affiliates page (/admin/affiliates): add creators, share their links, see sales and what's owed. */
export function AffiliatesView({ affiliates, choices, links }: {
  affiliates: AffiliateRow[];
  choices: LinkChoice[];
  /** Each creator's full link, by id. */
  links: Record<string, string>;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [percent, setPercent] = useState("15");
  const [destination, setDestination] = useState(choices.find((choice) => !choice.off && !choice.hidden)?.value ?? "home");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [payout, setPayout] = useState<AffiliateRow | null>(null);
  const chosen = choices.find((choice) => choice.value === destination);
  const linkBase = `${chosen?.base ?? ""}/via/`;
  const finalCode = clean(code || name);
  const taken = affiliates.some((a) => a.code === finalCode);
  const codeProblem = !finalCode ? null : finalCode.length < 3 ? "Use at least 3 letters or numbers." : taken ? `${finalCode} is already used.` : null;
  const pct = Number(percent);
  const pctProblem = !Number.isInteger(pct) || pct < 1 || pct > 90 ? "From 1 to 90." : null;
  const money = (amount: number, currency: string | null) => formatMoney(amount, currency ?? "usd");

  const confirm = useProfitConfirm("commission");
  /** Sends it, and when the server holds it back over the profit left, asks before sending it again. */
  const send = async (body: Record<string, unknown>, title: string, go: string) => {
    // Once costs were given, it's checked again with them.
    for (let answer: ProfitAnswer = "recheck"; ;) {
      try { await call(answer === "go" ? { ...body, acknowledged: true } : body); return true; } catch (failure) {
        if (!(failure instanceof HeldBack)) throw failure;
        answer = await confirm.ask(failure.ask, title, go);
        if (!answer) return false;
      }
    }
  };
  const create = async () => {
    setPending("create"); setError("");
    try {
      if (!(await send({ action: "create", name, email, code: finalCode, commissionPercent: pct, destination }, `Add ${name.trim()} at ${pct}%?`, "Add them anyway"))) { setPending(null); return; }
      toast.success(`${name.trim()} is set up`, { description: `Their link: ${readable(linkBase)}${finalCode}` });
      setName(""); setEmail(""); setCode(""); router.refresh();
    } catch (failure) { setError((failure as Error).message); }
    setPending(null);
  };
  const toggle = async (a: AffiliateRow) => {
    setPending(a.id);
    try { if (!(await send({ action: "active", id: a.id, active: !a.active }, `Turn on ${a.name}'s ${a.commission_percent}%?`, "Turn it on anyway"))) { setPending(null); return; } toast.success(a.active ? `${a.name}'s link is paused` : `${a.name}'s link is live again`); router.refresh(); }
    catch (failure) { toast.error((failure as Error).message); }
    setPending(null);
  };
  const markPaid = async (a: AffiliateRow) => {
    setPending(a.id);
    try { const result = await call({ action: "payout", id: a.id }); toast.success("Payout recorded", { description: `${money(result.paid, result.currency)} to ${a.name}.` }); router.refresh(); }
    catch (failure) { toast.error((failure as Error).message); }
    setPending(null);
  };
  const copy = async (a: AffiliateRow) => {
    try { await navigator.clipboard.writeText(links[a.id]); toast.success("Link copied", { description: readable(links[a.id]) }); }
    catch { toast.error("Couldn't copy. Select the link and copy it instead."); }
  };

  return <>
    <section className="workspace-panel form-panel sl-create" aria-labelledby="af-create-title">
      <div className="sl-create-head"><h2 id="af-create-title">New affiliate</h2><p>A creator, reviewer or friend of the brand. They share their link; you pay them a share of the goods it sells.</p></div>
      <div className="sl-grid">
        <label className="sl-field">
          <span className="sl-label">Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Maya Lopez" />
        </label>
        <label className="sl-field">
          <span className="sl-label">Email <span className="optional">optional</span></span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} placeholder="For your records" />
        </label>
        <label className="sl-field">
          <span className="sl-label">Link code</span>
          <input value={code} onChange={(e) => setCode(e.target.value)} onBlur={() => code && setCode(clean(code))} maxLength={40} placeholder={clean(name) || "maya"} aria-invalid={!!codeProblem} aria-describedby="af-code-help" />
          <small id="af-code-help" className={`sl-hint${codeProblem ? " is-error" : ""}`}>{codeProblem ?? (finalCode ? `${readable(linkBase)}${finalCode}` : "Made from their name unless you choose one.")}</small>
        </label>
        <label className="sl-field">
          <span className="sl-label">Commission</span>
          <input type="number" inputMode="numeric" min={1} max={90} step={1} value={percent} onChange={(e) => setPercent(e.target.value)} aria-invalid={!!pctProblem} aria-describedby="af-pct-help" />
          <small id="af-pct-help" className={`sl-hint${pctProblem ? " is-error" : ""}`}>{pctProblem ?? "Percent of the goods in each order, after discounts and refunds. Delivery and tax don't count. 10 to 20% is common."}</small>
        </label>
        <div className="sl-field sl-wide">
          <span className="sl-label" id="af-dest-label">Link goes to</span>
          <LinkChoiceSelect choices={choices} value={destination} onChange={setDestination} labelledBy="af-dest-label" />
          {chosen?.off && <small className="sl-hint is-warn">{chosen.off}</small>}
          <small className="sl-hint">Sales count for 30 days after someone visits through the link, on any product.</small>
        </div>
      </div>
      <ProfitPanel kind="commission" question={pctProblem ? null : { kind: "commission", commissionPercent: pct }} waiting="Enter a commission to see it." />
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="button" className="button primary" onClick={create} disabled={!name.trim() || !finalCode || !!codeProblem || !!pctProblem || pending === "create"}>
        <Plus size={16} />{pending === "create" ? "Adding…" : "Add affiliate"}
      </button>
    </section>

    <section className="workspace-panel">
      <div className="panel-heading"><h2>Your affiliates <span className="count">{affiliates.length}</span></h2><span className="muted">Goods sold, after discounts and refunds</span></div>
      {affiliates.length ? <div className="table-scroll"><table className="sl-table">
        <thead><tr><th>Affiliate</th><th>Visits</th><th>Orders</th><th>Sales</th><th>Commission</th><th><span className="sl-sr">Actions</span></th></tr></thead>
        <tbody>{affiliates.map((a) => <tr key={a.id} className={a.active ? "" : "is-off"}>
          <td>
            <strong>{a.name}</strong>
            <button type="button" className="sl-copy" onClick={() => copy(a)} title="Copy link"><span>{readable(links[a.id]).slice(0, -a.code.length)}<b>{a.code}</b></span><Copy size={14} aria-hidden /></button>
            <small>{a.commission_percent}% commission{a.active ? "" : " · Paused"}</small>
          </td>
          <td><strong>{a.clicks}</strong></td>
          <td><strong>{a.stats.orders}</strong></td>
          <td><strong>{a.stats.orders ? money(a.stats.revenue, a.stats.currency) : "—"}</strong></td>
          <td><strong>{money(a.owed, a.stats.currency)} owed</strong><small>{money(a.paid_out, a.stats.currency)} paid so far</small></td>
          <td className="sl-actions">
            {a.owed > 0 && <button type="button" className="button secondary small" disabled={pending === a.id} onClick={() => setPayout(a)}><HandCoins size={14} />Mark paid</button>}
            <button type="button" className="button secondary small" disabled={pending === a.id} onClick={() => toggle(a)}>{a.active ? "Pause" : "Turn on"}</button>
          </td>
        </tr>)}</tbody>
      </table></div>
        : <div className="empty-state"><UsersRound size={28} /><h3>Your first creator starts here.</h3><p>Add someone who talks about your products and give them a reason to keep doing it.</p></div>}
    </section>

    {confirm.dialog}
    <AlertDialog open={!!payout} onOpenChange={(open) => !open && setPayout(null)}>
      <AlertDialogContent className="confirm-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>Mark {payout ? money(payout.owed, payout.stats.currency) : ""} as paid?</AlertDialogTitle>
          <AlertDialogDescription>
            Pay {payout?.name} yourself first (bank transfer, PayPal or similar). This only records that you have, so what&apos;s owed goes back to zero.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="button secondary">Cancel</AlertDialogCancel>
          <AlertDialogAction className="button primary" onClick={() => { if (payout) void markPaid(payout); setPayout(null); }}>Record payout</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <div className="workspace-note"><Copy size={16} /><span>Creators can also add <b>?via={affiliates[0]?.code ?? "their-code"}</b> to any page of your store. A sale counts when the shopper starts checkout within 30 days of visiting through the link; if they used two creators&apos; links, the latest one gets it. Commission is worked out on the goods: discounts and refunds come off first, delivery and sales tax are left out, and a gift card counts as payment.</span></div>
  </>;
}
