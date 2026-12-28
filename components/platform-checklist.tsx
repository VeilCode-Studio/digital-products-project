"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRight, Check, CircleDashed, Loader2, Plug } from "lucide-react";
import { toast } from "sonner";
import { callChecklist } from "@/components/checklist/call-checklist";
import type { LiveCheck } from "@/lib/platform-checklist";

function StatusIcon({ status }: { status: LiveCheck["status"] }) {
  if (status === "done") return <span className="golive-icon done" aria-label="Done"><Check size={14} /></span>;
  if (status === "warn") return <span className="golive-icon warn" aria-label="Worth a look"><AlertTriangle size={13} /></span>;
  return <span className="golive-icon todo" aria-label="To do"><CircleDashed size={14} /></span>;
}

function ConnectCj() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  return <div className="golive-action">
    <button type="button" className="button secondary small" disabled={pending} onClick={async () => {
      setPending(true); setMessage(null);
      try {
        const response = await fetch("/api/admin/fulfillment/cj", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "connect-updates" }) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "CJ couldn't be reached. Please try again.");
        setMessage({ text: `Connected. CJ now sends updates for ${data.products} product${data.products === 1 ? "" : "s"}.`, failed: false });
        router.refresh();
      } catch (error) { setMessage({ text: (error as Error).message, failed: true }); } finally { setPending(false); }
    }}>{pending ? <Loader2 className="spin" size={14} /> : <Plug size={14} />}{pending ? "Connecting…" : "Connect CJ updates"}</button>
    {message && <p role="status" className={message.failed ? "form-error" : "save-success"}>{message.text}</p>}
  </div>;
}

/** What PodStore itself needs. Only the platform owner sees it. */
export function PlatformChecklist({ checks }: { checks: LiveCheck[] }) {
  const router = useRouter();
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const isDone = (check: LiveCheck) => (check.tick ? ticks[check.id] ?? check.status === "done" : check.status === "done");
  const open = checks.filter((check) => !isDone(check)).length;
  async function toggle(id: string, on: boolean) {
    setTicks((current) => ({ ...current, [id]: on }));
    try { await callChecklist({ action: "platform", item: id, on }); router.refresh(); }
    catch (error) { setTicks((current) => ({ ...current, [id]: !on })); toast.error((error as Error).message); }
  }
  return <section className="workspace-panel golive-group" id="platform-checklist" aria-labelledby="platform-checklist-title">
    <header><h2 id="platform-checklist-title">PodStore itself</h2><p>{open ? `${open} to look at.` : "All clear."} Keys, scheduled jobs, hosting and your CJ account. Only you see this.</p></header>
    <ul className="golive-list golive-columns">{checks.map((check) => <li key={check.id} className="golive-item">
      {check.tick ? <input type="checkbox" id={`platform-${check.id}`} checked={isDone(check)} onChange={(event) => void toggle(check.id, event.target.checked)} /> : <StatusIcon status={check.status} />}
      <div>
        {check.tick ? <label htmlFor={`platform-${check.id}`}><strong>{check.title}</strong></label> : <strong>{check.title}</strong>}
        <p>{check.detail}</p>
        {check.link && <Link href={check.link.href} className="golive-link">{check.link.label} <ArrowRight size={13} /></Link>}
        {check.action === "connect-cj" && <ConnectCj />}
      </div>
    </li>)}</ul>
  </section>;
}
