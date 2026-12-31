"use client";
import { Suspense, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, LoaderCircle } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { monaSans } from "@/app/studio-fonts";
import { formatMoney } from "@/lib/store-config";
import { goalCheckFrom, MOST_OF_ONE, profitWarnings, uncostedWarning, type ProfitCheck, type ProfitFacts, type ProfitRow, type UncostedProduct } from "@/lib/profit-shared";
import { anyTyped, badCosts, CostFields, costEntries, saveCosts, type TypedCost, type TypedCosts } from "@/components/cost-fields";
import "@/app/admin/profit.css";

// The profit left per sale, wherever a merchant sets something that takes from it: a sale, a code, a creator's
// commission or a free-shipping amount. The figures come from the server (lib/profit-check.ts); this shows them,
// and asks before going ahead with something that could lose money.

const PROBLEMS = { loss: "Could lose money", cost: "Cost not known", delivery: "Delivery cost not known" };
/** A sale that leaves exactly nothing isn't a loss, and is said so. */
const problemOf = (row: ProfitRow) => row.problem === "loss" && Math.min(row.after ?? 0, row.worst?.profit ?? 0, row.free?.profit ?? 0) === 0 ? "Could make nothing" : row.problem && PROBLEMS[row.problem];
export type ProfitFor = "sale" | "code" | "commission" | "free-shipping";
const COLUMNS: Record<ProfitFor, { middle: string | null; after: string }> = {
  sale: { middle: "In the sale", after: "Profit in the sale" }, code: { middle: "With the code", after: "Profit with the code" },
  commission: { middle: "Creator earns", after: "Profit after commission" }, "free-shipping": { middle: null, after: "Profit with free delivery" },
};

export function ProfitTable({ profit, kind, onCosts, keep, costs }: {
  profit: ProfitCheck; kind: ProfitFor;
  /** Lets the merchant type a missing cost right here; called once it's saved, to work the figures out again. */
  onCosts?: () => void;
  /** Takes the typed costs instead of saving them, where the caller saves them itself. */
  keep?: (costs: TypedCost[]) => void;
  /** The dialog's own cost fields, shown in the same place: its button saves them. */
  costs?: ReactNode;
}) {
  const [all, setAll] = useState(false), columns = COLUMNS[kind];
  if (!profit.rows.length) return <p className="pc-quiet">{kind === "free-shipping" ? "No physical products here yet, so there's nothing to deliver." : "No published products here yet, so there's nothing to sell."}</p>;
  const rows = all ? profit.rows : profit.rows.slice(0, 5), warnings = profitWarnings(profit);
  const money = (amount: number | null, currency: string) => (amount === null ? "Not known" : formatMoney(amount, currency));
  const goal = kind === "free-shipping";
  const middle = (row: ProfitRow) => formatMoney(kind === "commission" ? row.commission : row.salePrice, row.currency);
  return <div className="pc-check">
    {warnings.length > 0 && <div className="pc-warn"><AlertTriangle size={16} aria-hidden="true" /><span>
      {warnings.map((text) => <span key={text}>{text}</span>)}
      {profit.unknown > 0 && !((onCosts || costs) && profit.uncosted?.length) && <span><Link href="/admin/margins">Add costs in Margins</Link></span>}</span></div>}
    {onCosts && !!profit.uncosted?.length && <AddCosts key={profit.uncosted.map((product) => product.productId).join()} products={profit.uncosted} onSaved={onCosts} keep={keep} />}
    {costs}
    <div className="pc-scroll"><table className={`pc-table${goal ? " is-goal" : ""}`}><thead><tr><th>Product</th><th>{goal ? "Smallest free order" : "Price"}</th>{columns.middle && <th>{columns.middle}</th>}<th>Profit now</th><th>{columns.after}</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.productId} className={row.problem ? `is-${row.problem}` : undefined}>
        <td><strong>{row.name}</strong>{(row.option || row.problem) && <small>{[row.option && `Lowest of ${row.options}: ${row.option}`, problemOf(row)].filter(Boolean).join(" · ")}</small>}</td>
        {goal && !row.free ? <><td>None</td><td>{money(row.before, row.currency)}</td><td><small>{MOST_OF_ONE} of these don&apos;t reach it</small></td></>
          : goal && row.free ? <><td>{formatMoney(row.free.goods, row.currency)}<small>{row.free.quantity === 1 ? "One on its own" : `${row.free.quantity} in one order`}</small></td><td>{money(row.free.before, row.currency)}</td></>
          : <><td>{formatMoney(row.price, row.currency)}</td>{columns.middle && <td>{middle(row)}</td>}<td>{money(row.before, row.currency)}</td></>}
        {(!goal || row.free) && <td><b>{money(goal ? row.free!.profit : row.after, row.currency)}</b>{!goal && row.atMost && <small>or less, delivery not known</small>}{row.code && <small>with {row.code}</small>}
          {row.worst && row.worst.quantity !== (goal ? row.free!.quantity : 1) && <small>{formatMoney(row.worst.profit, row.currency)} on {row.worst.quantity} in one order{row.worst.freeDelivery ? ", delivered free" : ""}</small>}</td>}
      </tr>)}</tbody></table></div>
    {profit.rows.length > 5 && <button type="button" className="pc-more" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${profit.rows.length} products`}</button>}
    <div className="pc-notes">
      <p>{profit.counted.length ? <><b>Also counted, as they can meet on one order:</b> {profit.counted.join(" · ")}.</> : "No other offer that's live now would add to this."} Only one code works per order.</p>
      <p><b>An estimate.</b> {profit.leavesOut.join(" ")}</p>
    </div>
  </div>;
}

type Checked = { for: string; profit: ProfitCheck | null; error: string };
/** The figures for what's typed so far. Null while there's nothing to check, or it can't be checked yet. */
export function useProfitCheck(question: Record<string, unknown> | null) {
  const [round, setRound] = useState(0), again = () => setRound((n) => n + 1);
  const target = question ? JSON.stringify(question) : "", [checked, setChecked] = useState<Checked | null>(null);
  useEffect(() => {
    if (!target) return;
    const control = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/admin/profit", { method: "POST", headers: { "Content-Type": "application/json" }, body: target, signal: control.signal });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.profit) throw new Error(data.error || "The profit left couldn't be worked out. Please try again.");
        setChecked({ for: target, profit: data.profit, error: "" });
      } catch (failure) { if (!control.signal.aborted) setChecked({ for: target, profit: null, error: failure instanceof TypeError ? "You seem to be offline, so the profit left can't be worked out." : (failure as Error).message }); }
    }, 400);
    return () => { clearTimeout(timer); control.abort(); };
  }, [target, round]);
  return { checked: target && checked?.for === target ? checked : null, again };
}

/** The missing costs, typed under the table that needs them. */
function AddCosts({ products, onSaved, keep }: { products: UncostedProduct[]; onSaved: () => void; keep?: (costs: TypedCost[]) => void }) {
  const [typed, setTyped] = useState<TypedCosts>({}), [pending, setPending] = useState(false), [error, setError] = useState("");
  const save = async () => {
    setPending(true); setError("");
    try { const costs = costEntries(products, typed); if (keep) keep(costs); else await saveCosts(costs); setTyped({}); onSaved(); }
    catch (failure) { setError((failure as Error).message); }
    setPending(false);
  };
  return <div className="pc-costs">
    <div className="pc-costs-head"><b>Add what you pay</b><span>Only you see this.</span></div>
    <CostFields products={products} typed={typed} onChange={setTyped} />
    {error && <p className="form-error" role="alert">{error}</p>}
    <button type="button" className="button secondary small" disabled={pending || !anyTyped(typed) || badCosts(typed)} onClick={() => void save()}>{pending ? "Saving…" : keep ? "Use these costs" : "Save costs"}</button>
  </div>;
}

const Panel = ({ children }: { children: ReactNode }) => <div className="pc-panel" role="group" aria-label="Profit left per sale">
  <div className="pc-head"><h3>Profit left per sale</h3><span>After the product, delivery and card fees</span></div>
  {children}
</div>;
const Working = () => <p className="pc-quiet" role="status"><LoaderCircle className="spin" size={15} aria-hidden="true" />Working it out…</p>;

/** "Profit left per sale", kept up to date under the field that changes it. */
export function ProfitPanel({ question, kind, waiting, keep }: { question: Record<string, unknown> | null; kind: ProfitFor; waiting?: string; keep?: (costs: TypedCost[]) => void }) {
  const { checked, again } = useProfitCheck(question);
  return <Panel>
    {!question ? <p className="pc-quiet">{waiting ?? "Fill in the details above to see it."}</p>
      : !checked ? <Working />
      : checked.profit ? <ProfitTable profit={checked.profit} kind={kind} onCosts={again} keep={keep} /> : <p className="pc-quiet" role="alert">{checked.error}</p>}
  </Panel>;
}

type GoalProfitProps = { threshold: number; productIds: string[]; digital: string[] };
/**
 * The same table for a storefront's free-shipping amount. The costs and prices come with the studio page (`facts`),
 * so a new amount is worked out here, without asking the server.
 */
export function GoalProfit({ facts, ...props }: GoalProfitProps & { facts: Promise<ProfitFacts | null> }) {
  return <Panel><Suspense fallback={<Working />}><GoalFigures {...props} facts={facts} /></Suspense></Panel>;
}
function GoalFigures({ facts: loading, threshold, productIds, digital }: GoalProfitProps & { facts: Promise<ProfitFacts | null> }) {
  const first = use(loading), [newer, setNewer] = useState<{ from: ProfitFacts | null; facts: ProfitFacts } | null>(null);
  const facts = newer?.from === first ? newer.facts : first;
  const profit = useMemo(() => facts && goalCheckFrom(facts, threshold, productIds, digital), [facts, threshold, productIds, digital]);
  const [failed, setFailed] = useState(""), [round, setRound] = useState(0);
  // Costs just saved, or a product added since the page opened: read them again.
  const missing = profit ? "" : productIds.join();
  useEffect(() => {
    if (!missing && !round) return;
    const control = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/admin/profit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "free-shipping-facts" }), signal: control.signal });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.facts) throw new Error(data.error || "The profit left couldn't be worked out. Please try again.");
        setFailed(""); setNewer({ from: first, facts: data.facts });
      } catch (failure) { if (!control.signal.aborted) setFailed(failure instanceof TypeError ? "You seem to be offline, so the profit left can't be worked out." : (failure as Error).message); }
    })();
    return () => control.abort();
  }, [missing, round, first]);
  // A product removed elsewhere is still in this draft: the rest can be shown.
  const shown = profit ?? (newer && facts ? goalCheckFrom(facts, threshold, productIds.filter((id) => facts.products.some(({ base }) => base.productId === id)), []) : null);
  return shown ? <ProfitTable profit={shown} kind="free-shipping" onCosts={() => setRound((n) => n + 1)} /> : failed ? <p className="pc-quiet" role="alert">{failed}</p> : <Working />;
}

export type ProfitAsk = { message: string; profit: ProfitCheck | null; uncosted?: UncostedProduct[] };
/** The server's "look at this first" answer, or null for any other. */
export function profitAsk(status: number, data: { error?: string; error_code?: string; profit?: ProfitCheck | null; uncosted?: UncostedProduct[] }): ProfitAsk | null {
  return status === 409 && data.error_code === "PROFIT_CHECK" ? { message: data.error ?? "", profit: data.profit ?? null, ...(data.uncosted?.length ? { uncosted: data.uncosted } : {}) } : null;
}

/** What the merchant chose: go ahead as it is, or check again now that costs were given. False: go back. */
export type ProfitAnswer = false | "go" | "recheck";
type Asking = ProfitAsk & { title: string; go: string; keep?: (costs: TypedCost[]) => void };

/** Shows the figures, and asks for costs that aren't known, before something that could lose money goes ahead. */
export function useProfitConfirm(kind: ProfitFor) {
  const [asking, setAsking] = useState<Asking | null>(null), [typed, setTyped] = useState<TypedCosts>({}), [saving, setSaving] = useState(false), [error, setError] = useState("");
  const answer = useRef<((choice: ProfitAnswer) => void) | null>(null);
  const settle = (choice: ProfitAnswer) => { answer.current?.(choice); answer.current = null; setAsking(null); };
  /** `keep` takes the typed costs instead of saving them, where the caller saves them itself. */
  const ask = useCallback((found: ProfitAsk, title: string, go: string, keep?: (costs: TypedCost[]) => void) => new Promise<ProfitAnswer>((resolve) => {
    answer.current?.(false); answer.current = resolve; setTyped({}); setError(""); setSaving(false); setAsking({ ...found, title, go, keep });
  }), []);
  const products = asking?.uncosted ?? asking?.profit?.uncosted ?? [], given = anyTyped(typed);
  // Nothing here is a loss: products are only missing what they cost.
  const only = !!asking && !asking.profit && products.length > 0;
  const goOn = async () => {
    if (!given || !asking) return settle("go");
    const costs = costEntries(products, typed);
    if (asking.keep) { asking.keep(costs); return settle("recheck"); }
    setSaving(true); setError("");
    try { await saveCosts(costs); settle("recheck"); } catch (failure) { setError((failure as Error).message); }
    setSaving(false);
  };
  // Before the figures, so on a phone they aren't out of sight below a long table.
  const fields = products.length > 0 && <div className="pc-costs">{!only && <div className="pc-costs-head"><b>Add what you pay</b><span>Only you see this.</span></div>}
    <CostFields products={products} typed={typed} onChange={setTyped} /></div>;
  const dialog: ReactNode = <AlertDialog open={!!asking} onOpenChange={(open) => { if (!open && !saving) settle(false); }}>
    <AlertDialogContent className={`${monaSans.variable} confirm-dialog pc-dialog`}>
      <AlertDialogHeader><AlertDialogTitle>{only ? products.length === 1 ? `What does ${products[0].name} cost you?` : "What do these cost you?" : asking?.title}</AlertDialogTitle>
        <AlertDialogDescription>{only ? `${uncostedWarning(products)} Add ${products.length === 1 ? "it" : "them"} now, or publish anyway and add ${products.length === 1 ? "it" : "them"} later.`
          : asking?.profit ? "Some products could lose money, or have a cost PodStore doesn't know. It's your call." : asking?.message}</AlertDialogDescription></AlertDialogHeader>
      {(asking?.profit || fields) && <div className="pc-dialog-body">
        {asking?.profit ? <ProfitTable profit={asking.profit} kind={kind} costs={fields} /> : fields}
      </div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <AlertDialogFooter>
        <AlertDialogCancel className="button secondary" disabled={saving}>Go back</AlertDialogCancel>
        <AlertDialogAction type="button" className="button primary" disabled={saving || badCosts(typed)} onClick={(event) => { event.preventDefault(); void goOn(); }}>{saving ? "Saving…" : given ? "Save costs and continue" : only ? "Publish anyway" : asking?.go}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
  return { ask, dialog };
}
