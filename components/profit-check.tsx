"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, LoaderCircle } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { monaSans } from "@/app/studio-fonts";
import { formatMoney } from "@/lib/store-config";
import { MOST_OF_ONE, profitWarnings, type ProfitCheck, type ProfitRow } from "@/lib/profit-shared";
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

export function ProfitTable({ profit, kind }: { profit: ProfitCheck; kind: ProfitFor }) {
  const [all, setAll] = useState(false), columns = COLUMNS[kind];
  if (!profit.rows.length) return <p className="pc-quiet">{kind === "free-shipping" ? "No physical products here yet, so there's nothing to deliver." : "No published products here yet, so there's nothing to sell."}</p>;
  const rows = all ? profit.rows : profit.rows.slice(0, 5), warnings = profitWarnings(profit);
  const money = (amount: number | null, currency: string) => (amount === null ? "Not known" : formatMoney(amount, currency));
  const goal = kind === "free-shipping";
  const middle = (row: ProfitRow) => formatMoney(kind === "commission" ? row.commission : row.salePrice, row.currency);
  return <div className="pc-check">
    {warnings.length > 0 && <div className="pc-warn"><AlertTriangle size={16} aria-hidden="true" /><span>
      {warnings.map((text) => <span key={text}>{text}</span>)}
      {profit.unknown > 0 && <span><Link href="/admin/margins">Add costs in Margins</Link></span>}</span></div>}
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
  }, [target]);
  return target && checked?.for === target ? checked : null;
}

/** "Profit left per sale", kept up to date under the field that changes it. */
export function ProfitPanel({ question, kind, waiting }: { question: Record<string, unknown> | null; kind: ProfitFor; waiting?: string }) {
  const checked = useProfitCheck(question);
  return <div className="pc-panel" role="group" aria-label="Profit left per sale">
    <div className="pc-head"><h3>Profit left per sale</h3><span>After the product, delivery and card fees</span></div>
    {!question ? <p className="pc-quiet">{waiting ?? "Fill in the details above to see it."}</p>
      : !checked ? <p className="pc-quiet" role="status"><LoaderCircle className="spin" size={15} aria-hidden="true" />Working it out…</p>
      : checked.profit ? <ProfitTable profit={checked.profit} kind={kind} /> : <p className="pc-quiet" role="alert">{checked.error}</p>}
  </div>;
}

export type ProfitAsk = { message: string; profit: ProfitCheck | null };
/** The server's "look at this first" answer, or null for any other. */
export function profitAsk(status: number, data: { error?: string; error_code?: string; profit?: ProfitCheck | null }): ProfitAsk | null {
  return status === 409 && data.error_code === "PROFIT_CHECK" ? { message: data.error ?? "", profit: data.profit ?? null } : null;
}

/** Shows the figures before something that could lose money goes ahead. `ask` resolves to whether the merchant said yes. */
export function useProfitConfirm(kind: ProfitFor) {
  const [asking, setAsking] = useState<(ProfitAsk & { title: string; go: string }) | null>(null);
  const answer = useRef<((yes: boolean) => void) | null>(null);
  const settle = (yes: boolean) => { answer.current?.(yes); answer.current = null; setAsking(null); };
  const ask = useCallback((found: ProfitAsk, title: string, go: string) => new Promise<boolean>((resolve) => { answer.current?.(false); answer.current = resolve; setAsking({ ...found, title, go }); }), []);
  const dialog: ReactNode = <AlertDialog open={!!asking} onOpenChange={(open) => { if (!open) settle(false); }}>
    <AlertDialogContent className={`${monaSans.variable} confirm-dialog pc-dialog`}>
      <AlertDialogHeader><AlertDialogTitle>{asking?.title}</AlertDialogTitle>
        <AlertDialogDescription>{asking?.profit ? "Some products could lose money, or have a cost PodStore doesn't know. It's your call." : asking?.message}</AlertDialogDescription></AlertDialogHeader>
      {asking?.profit && <ProfitTable profit={asking.profit} kind={kind} />}
      <AlertDialogFooter>
        <AlertDialogCancel className="button secondary">Go back</AlertDialogCancel>
        <AlertDialogAction className="button primary" onClick={() => settle(true)}>{asking?.go}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
  return { ask, dialog };
}
