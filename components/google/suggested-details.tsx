"use client";
import { useState } from "react";
import { toast } from "sonner";
import { ChevronDown, LoaderCircle, Sparkles } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import type { ListingRow } from "@/lib/google-listings";
import { callMerchant } from "./merchant-admin";

/** What PodStore read from the merchant's own products, to check and save in one go. */
export function SuggestedDetails({ rows, onRows }: { rows: ListingRow[]; onRows: (rows: ListingRow[]) => void }) {
  const found = rows.filter((row) => row.suggested && row.problems.length);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!found.length) return null;
  const chosen = found.filter((row) => !skipped.has(row.id)).slice(0, 500), complete = found.filter((row) => row.suggested!.complete).length;
  const toggle = (id: string) => setSkipped((now) => { const next = new Set(now); if (!next.delete(id)) next.add(id); return next; });
  const count = (n: number) => `${n} product${n === 1 ? "" : "s"}`;

  async function use() {
    setBusy(true);
    try {
      const reply = await callMerchant<{ updated: number; failed: number; listings: ListingRow[] }>("applySuggested", { ids: chosen.map((row) => row.id) });
      onRows(reply.listings); setSkipped(new Set()); setOpen(false);
      if (reply.failed) toast.warning(`${count(reply.updated)} filled in. ${reply.failed} couldn't be changed; try those again.`);
      else toast.success(`${count(reply.updated)} filled in`, { description: "Google gets the details the next time it reads your products." });
    } catch (error) { toast.error((error as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <section className="gs" aria-labelledby="gs-title">
      <header>
        <span className="gs-icon"><Sparkles size={18} aria-hidden /></span>
        <div><h2 id="gs-title">PodStore can fill in {count(found.length)} for you</h2>
          <p>Read from your product names, options and suppliers. {complete === found.length ? "They'll have everything Google needs." : `${complete} will be complete; the rest need a detail only you know.`} Your product pages don&apos;t change.</p></div>
        <div className="gm-row">
          <button type="button" className="action-btn is-neutral" aria-expanded={open} aria-controls="gs-list" onClick={() => setOpen((now) => !now)}>{open ? "Hide" : "Check them"}<ChevronDown className={open ? "is-up" : ""} aria-hidden /></button>
          <button type="button" className="action-btn is-primary" disabled={busy || !chosen.length} onClick={() => void use()}>{busy && <LoaderCircle className="spin" aria-hidden />}Use for {count(chosen.length)}</button>
        </div>
      </header>
      {open && <div className="gs-table" id="gs-list" role="table" aria-label="Suggested Google details">
        <div className="gs-row gs-head" role="row"><span role="columnheader" className="gd-hidden">Use</span><span role="columnheader">Product</span><span role="columnheader">What PodStore will fill in, and why</span><span role="columnheader">Afterwards</span></div>
        {found.map((row) => (
          <div className="gs-row" role="row" key={row.id}>
            <span role="cell"><Checkbox aria-label={`Use for ${row.name}`} checked={!skipped.has(row.id)} onCheckedChange={() => toggle(row.id)} /></span>
            <span role="cell" className="gd-product"><strong>{row.name}</strong><small>{row.shop}</small></span>
            <span role="cell"><ul className="gs-values">{row.suggested!.lines.map((line) => <li key={line.what}><strong>{line.what}</strong><small>{line.why}</small></li>)}</ul></span>
            <span role="cell" className={row.suggested!.complete ? "gm-ok" : "gs-more"}>{row.suggested!.complete ? "Complete" : "Needs more from you"}</span>
          </div>
        ))}
      </div>}
    </section>
  );
}
