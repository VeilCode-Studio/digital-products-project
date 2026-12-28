import Link from "next/link";
import { ArrowRight, CheckCircle2, ListChecks, ShieldCheck } from "lucide-react";
import { storeChecklists } from "@/lib/checklist";
import { KIND_LABELS, type StoreChecklist } from "@/lib/checklist-shared";
import { platformChecks } from "@/lib/platform-checklist";
import { StepMark } from "./step-row";
import "./checklist.css";

const SHOWN = 4;
const guide = (list: StoreChecklist) => `/admin/setup?store=${encodeURIComponent(list.id)}`;

/** Overview: the next step for each store, anything stopping orders or payments first. */
export async function NextSteps({ storeId, place }: { storeId: string; place: string }) {
  let all: StoreChecklist[];
  try { all = await storeChecklists(storeId); }
  catch (error) {
    console.error("Checklists unavailable", error instanceof Error ? error.message.slice(0, 200) : "");
    return <section className="ws-card ck-next"><h2>Next steps</h2><p className="ck-note" role="alert">Your stores couldn&apos;t be checked just now. Reload in a moment.</p></section>;
  }
  const lists = all.filter((list) => place === "all" || list.id === "new" || (place === "standalone" ? list.kind === "single" || list.kind === "page" : list.id === place));
  const open = lists.filter((list) => !list.clear), shown = open.slice(0, SHOWN), more = open.length - shown.length;
  return <section className="ws-card ck-next" aria-labelledby="next-steps">
    <div className="ws-between"><h2 id="next-steps">Next steps</h2>
      {open.length ? <Link href="/admin/setup"><ListChecks aria-hidden />{more > 0 ? `${more} more ${more === 1 ? "store" : "stores"}` : "See every step"}</Link> : <span className="ws-good"><CheckCircle2 aria-hidden /> All clear</span>}</div>
    {shown.length > 0 ? <ul>{shown.map((list) => { const step = list.next!; return <li key={list.id}>
      <div className="ck-store"><Link href={guide(list)}>{list.name}</Link><span>{list.kind === "new" ? KIND_LABELS.new : `${KIND_LABELS[list.kind]} · ${list.live ? "Live" : list.kind === "other" ? "Closed" : "Draft"}`}</span></div>
      <div className="ck-what"><StepMark step={step} /><div><strong>{step.title}</strong><p>{step.detail}</p></div></div>
      <Link className="ck-count" href={guide(list)} aria-label={`${list.name}: ${list.done} of ${list.total} steps done`}><i style={{ "--part": list.done / list.total } as React.CSSProperties} />{list.done} of {list.total}</Link>
      <Link className={step.blocking ? "button primary small" : "button secondary small"} href={step.action && !step.waiting && !step.install ? step.action.href : guide(list)}>{step.action && !step.waiting && !step.install ? step.action.label : "Open"}<ArrowRight size={14} aria-hidden /></Link>
    </li>; })}</ul>
      : <p className="ck-note">{lists.length ? `Nothing is open for ${lists.length === 1 ? lists[0].name : `your ${lists.length} stores`}.` : "Nothing is open here."}</p>}
  </section>;
}

export function NextStepsLoading() {
  return <section className="ws-card ck-next" role="status" aria-label="Checking your stores"><h2>Next steps</h2><ul aria-hidden="true">{[0, 1, 2].map((row) => <li key={row} className="is-loading" />)}</ul></section>;
}

/** For the platform owner only: PodStore's own keys, jobs and hosting. */
export async function PlatformNextStep() {
  const open = await platformChecks().then(({ checks }) => checks.filter((check) => check.status !== "done"), () => []);
  if (!open.length) return null;
  return <p className="ck-platform"><ShieldCheck size={17} aria-hidden /><span><strong>PodStore itself:</strong> {open[0].title}{open.length > 1 ? ` and ${open.length - 1} more` : ""}.</span><Link href="/admin/platform#platform-checklist">Platform controls</Link></p>;
}
