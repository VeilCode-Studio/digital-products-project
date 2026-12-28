"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, Check, Circle, CircleHelp, LoaderCircle, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { callApps } from "@/components/apps-view";
import { APPS } from "@/lib/apps";
import type { ChecklistStep } from "@/lib/checklist-shared";
import { callChecklist } from "./call-checklist";
import "./checklist.css";

/** The mark in front of a step, the same everywhere the list shows. */
export function StepMark({ step }: { step: Pick<ChecklistStep, "status" | "blocking"> }) {
  if (step.status === "done") return <span className="ck-mark is-done" role="img" aria-label="Done"><Check size={13} strokeWidth={2.6} /></span>;
  if (step.status === "skipped") return <span className="ck-mark is-skipped" role="img" aria-label="Skipped"><Minus size={13} /></span>;
  if (step.status === "unknown") return <span className="ck-mark is-unknown" role="img" aria-label="Couldn't be checked"><CircleHelp size={14} /></span>;
  return step.blocking ? <span className="ck-mark is-blocking" role="img" aria-label="Needs you now"><AlertCircle size={14} /></span>
    : <span className="ck-mark" role="img" aria-label="To do"><Circle size={12} /></span>;
}

/** What a step offers: its tool, its app, or the merchant's own word for it. */
export function StepActions({ store, step, primary = false, onChange }: { store: string; step: ChecklistStep; primary?: boolean; onChange?: () => void }) {
  const router = useRouter(), [busy, setBusy] = useState(false);
  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    try { await work(); onChange?.(); router.refresh(); }
    catch (error) { toast.error((error as Error).message); }
    finally { setBusy(false); }
  }
  const set = (on: boolean) => run(() => callChecklist({ action: "tick", store, item: step.id, on }));
  const look = primary ? "button primary" : "ck-link", closed = step.status === "skipped" || (step.manual === "tick" && step.status === "done");
  return <div className="ck-actions">
    {step.status !== "skipped" && step.install && <button type="button" className={look} disabled={busy} onClick={() => run(() => callApps("install", step.install!))}>{busy ? <LoaderCircle className="ck-spin" size={14} aria-hidden /> : <Plus size={14} aria-hidden />}Install {APPS[step.install].name}</button>}
    {step.status !== "skipped" && !step.install && step.action && <Link className={look} href={step.action.href}>{step.action.label}<ArrowRight size={14} aria-hidden /></Link>}
    {step.manual && !step.waiting && <button type="button" className={step.manual === "tick" && !closed ? look : "ck-quiet"} disabled={busy} onClick={() => set(!closed)}>{closed ? step.status === "skipped" ? "Bring back" : "Undo" : step.manual === "tick" ? <><Check size={14} aria-hidden />Mark as done</> : "Skip"}</button>}
  </div>;
}

export function StepRow({ store, step, onChange }: { store: string; step: ChecklistStep; onChange?: () => void }) {
  const extra = step.status === "open" ? (step.problems ?? []).filter((problem) => problem !== step.detail && !step.detail.endsWith(problem)) : [];
  return <li className={`ck-row is-${step.status}`}>
    <StepMark step={step} />
    <div className="ck-copy"><strong>{step.title}</strong><p>{step.detail}</p>{extra.length > 0 && <ul>{extra.map((problem) => <li key={problem}>{problem}</li>)}</ul>}</div>
    {step.status !== "done" || step.manual ? <StepActions store={store} step={step} onChange={onChange} /> : null}
  </li>;
}
