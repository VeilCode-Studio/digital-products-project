"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, RefreshCw, X } from "lucide-react";
import type { updatePlan } from "@/lib/margins-shared";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";

type Target = { id: string; name: string };
type Mode = "refresh" | "replace";
type Costs = { updated: number; unmatched: number; remaining: number; kept: number };
type Run = { state: "running" | "stopping" | "done"; mode: Mode; total: number; done: number; current: string; updated: number; kept: number; notes: (Target & { note: string; failed: boolean })[]; left: Target[] };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One product's costs from its supplier. Many variants take several requests, each carrying on where the last one stopped. */
export async function requestCosts(productId: string, mode: Mode, stopped: () => boolean = () => false): Promise<Costs> {
  const total: Costs = { updated: 0, unmatched: 0, remaining: 0, kept: 0 };
  for (let start = 0, busy = 0; ;) {
    const response = await fetch("/api/admin/suppliers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "record-costs", productId, mode, start }) });
    const data = await response.json().catch(() => ({}));
    // Too many lookups in a minute: wait for the next one rather than fail the product.
    if (response.status === 429 && busy < 8 && !stopped()) { busy += 1; await wait(10_000); continue; }
    if (!response.ok) throw new Error(data.error || "The supplier couldn't be reached. Please try again.");
    total.updated += data.updated ?? 0; total.unmatched += data.unmatched ?? 0; total.kept += data.kept ?? 0; total.remaining = data.remaining ?? 0;
    if (!total.remaining || !(data.next > start) || stopped()) return total;
    start = data.next;
  }
}

/** Updates a list of products one at a time, so CJ isn't rushed and one failure doesn't stop the rest. */
export function useSupplierUpdate() {
  const router = useRouter(), [run, setRun] = useState<Run | null>(null), stop = useRef(false);
  // Leaving the page ends it after the product in hand; everything done so far is saved.
  useEffect(() => { stop.current = false; return () => { stop.current = true; }; }, []);

  const start = async (targets: Target[], mode: Mode) => {
    stop.current = false;
    let now: Run = { state: "running", mode, total: targets.length, done: 0, current: "", updated: 0, kept: 0, notes: [], left: [] };
    const show = (changes: Partial<Run>) => { now = { ...now, ...changes }; setRun({ ...now, state: now.state === "running" && stop.current ? "stopping" : now.state }); };
    for (const [index, target] of targets.entries()) {
      if (stop.current) { now.left = targets.slice(index); break; }
      show({ current: target.name });
      try {
        const costs = await requestCosts(target.id, mode, () => stop.current);
        const note = costs.remaining ? `${plural(costs.remaining, "variant")} still to do` : costs.unmatched ? `${plural(costs.unmatched, "variant")} not matched to a CJ option. Choose it in the product editor.` : "";
        show({ done: index + 1, updated: now.updated + costs.updated, kept: now.kept + costs.kept, notes: note ? [...now.notes, { ...target, note, failed: costs.remaining > 0 }] : now.notes });
      } catch (failure) {
        const note = failure instanceof TypeError ? "The connection dropped." : (failure as Error).message;
        show({ done: index + 1, notes: [...now.notes, { ...target, note, failed: true }] });
      }
    }
    show({ state: "done", current: "" });
    router.refresh();
  };
  const halt = () => { stop.current = true; setRun((current) => current && { ...current, state: "stopping" }); };
  return { run, start, halt, clear: () => setRun(null), busy: !!run && run.state !== "done" };
}
type Update = ReturnType<typeof useSupplierUpdate>;

/** "Update all": says what will happen to the listed products first, then starts. */
function UpdateButton({ plan, place, update }: { plan: ReturnType<typeof updatePlan>; place?: string; update: Update }) {
  const [open, setOpen] = useState(false), [replace, setReplace] = useState(false);
  const count = plan.targets.length, cj = plan.cj > 0, printful = plan.variants > plan.cj;
  const from = cj && printful ? "CJ and Printful" : cj ? "CJ" : "Printful";
  return <>
    <button type="button" className="button primary mg-update" disabled={!count || update.busy} title={count ? undefined : "None of the listed products come from CJ or Printful"} onClick={() => { setReplace(false); setOpen(true); }}>
      <RefreshCw size={15} className={update.busy ? "spin" : ""} aria-hidden="true" /> {update.busy ? "Updating…" : `Update all${count ? ` (${count})` : ""}`}
    </button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="mg-confirm">
        <DialogTitle>Update {plural(count, "product")} from {from}?</DialogTitle>
        <DialogDescription>{place ? `${place}: the` : "The"} {count === 1 ? "product" : "products"} in your list now, with {plural(plan.variants, "variant")}.{plan.skipped > 0 ? ` ${plural(plan.skipped, "other")} in the list ${plan.skipped === 1 ? "has" : "have"} no CJ or Printful link and will be left out.` : ""}</DialogDescription>
        <dl>
          {cj && <div><dt>CJ</dt><dd>Unit cost and US shipping</dd></div>}
          {printful && <div><dt>Printful</dt><dd>US shipping</dd></div>}
          <div><dt>Stays the same</dt><dd>Your selling prices and store pages</dd></div>
        </dl>
        {plan.own > 0 && <label className="mg-replace"><Checkbox checked={replace} onCheckedChange={(checked) => setReplace(checked === true)} />
          <span><strong>Replace my own figures too</strong><small>{plural(plan.own, "variant")} {plan.own === 1 ? "has" : "have"} a cost you typed or that came from a real order. {plan.own === 1 ? "It is" : "They are"} kept unless you tick this.</small></span></label>}
        <p>{plan.cj > 50 ? "CJ answers about one question a second, so this can take several minutes. " : ""}Keep this page open until it finishes. You can stop at any time.</p>
        <div className="mg-confirm-foot">
          <button type="button" className="button secondary" onClick={() => setOpen(false)}>Cancel</button>
          <button type="button" className="button primary" onClick={() => { setOpen(false); void update.start(plan.targets, replace ? "replace" : "refresh"); }}>Update {plural(count, "product")}</button>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}

function UpdateProgress({ update: { run, start, halt, clear } }: { update: Update }) {
  if (!run) return null;
  if (run.state !== "done") return <div className="mg-run" role="status">
    <div className="mg-run-line"><strong>{run.state === "stopping" ? "Stopping after this product" : `Updating ${Math.min(run.done + 1, run.total)} of ${run.total}`}</strong><span>{run.current}</span>
      <button type="button" className="button secondary small" disabled={run.state === "stopping"} onClick={halt}>Stop</button></div>
    <Progress value={run.done} max={run.total} aria-label="Products updated" />
  </div>;
  const failed = run.notes.filter((item) => item.failed), again = [...failed.map(({ id, name }) => ({ id, name })), ...run.left], fine = !run.notes.length && !run.left.length;
  return <div className={`mg-run is-done${fine ? " is-fine" : ""}`} role="status">
    <div className="mg-run-line">
      {fine ? <CircleCheck size={18} aria-hidden="true" /> : <CircleAlert size={18} aria-hidden="true" />}
      <strong>{run.left.length ? `Stopped after ${run.done} of ${plural(run.total, "product")}` : `${plural(run.total - failed.length, "product")} updated${failed.length ? `, ${failed.length} not finished` : ""}`}</strong>
      <span>{plural(run.updated, "variant")} updated{run.kept ? ` · your own figures kept on ${run.kept}` : ""}</span>
      {again.length > 0 && <button type="button" className="button secondary small" onClick={() => void start(again, run.mode)}>{run.left.length ? `Continue (${again.length})` : `Try ${failed.length === 1 ? "it" : "those"} again`}</button>}
      <button type="button" className="mg-run-close" aria-label="Dismiss" onClick={clear}><X size={16} aria-hidden="true" /></button>
    </div>
    {run.notes.length > 0 && <ul>{run.notes.map((item) => <li key={item.id}><strong>{item.name}</strong><span>{item.note}</span></li>)}</ul>}
  </div>;
}

export const SupplierUpdate = { Button: UpdateButton, Progress: UpdateProgress };
