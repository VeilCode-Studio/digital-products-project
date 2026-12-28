"use client";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { LaunchPanel } from "@/components/launch/launch-panel";
import type { StoreChecklist } from "@/lib/checklist-shared";
import { readChecklist } from "./call-checklist";
import { StepRow } from "./step-row";

/** The studio's "Ready to share": this storefront's checklist, read again after each save. */
export function ReadyList({ store, refresh, products }: { store: string; refresh: number; products?: { id: string; name: string }[] }) {
  const [list, setList] = useState<StoreChecklist | null>(null), [error, setError] = useState("");
  const load = useCallback(() => readChecklist(store).then((next) => { setList(next); setError(""); }, (failure: Error) => setError(failure.message)), [store]);
  useEffect(() => { void load(); }, [load, refresh]);
  if (error && !list) return <p className="form-error" role="alert">{error} <button type="button" className="ck-quiet" onClick={() => void load()}>Try again</button></p>;
  if (!list) return <ul className="ck-list" role="status" aria-label="Checking your store">{Array.from({ length: 5 }, (_, i) => <li key={i} className="ck-row is-loading" />)}</ul>;
  // Publishing has its own button right below, and the sale steps their own panel.
  const steps = list.steps.filter((step) => step.group !== "sale").map((step) => (step.id === "publish" ? { ...step, action: undefined } : step));
  return <>
    <p className="ck-summary" role="status">{list.clear ? <><CheckCircle2 size={15} aria-hidden />All clear: nothing is open for this store.</> : `${list.done} of ${list.total} done, from your last save.`}</p>
    <ul className="ck-list">{steps.map((step) => <StepRow key={step.id} store={list.id} step={step} onChange={load} />)}</ul>
    {list.live && list.productId && <LaunchPanel productId={list.productId} products={products} refresh={refresh} onChange={load} />}
  </>;
}
