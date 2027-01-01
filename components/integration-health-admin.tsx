"use client";
import { useState } from "react";
import { Activity, CircleAlert, CircleCheck, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { IntegrationAlert } from "@/lib/integration-health";

const NAMES: Record<string, string> = { cj: "CJ Dropshipping", cj_wallet: "CJ wallet (can it pay for waiting orders?)", domains: "Buying domains (Vercel and Stripe keys)", domain_orders: "Domain orders that need you" };
const when = (iso: string | null) => iso ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) : "—";

/** Platform-wide integrations: whether each still works, since when it's failing, and a "Check now" button. */
export function IntegrationHealthAdmin({ initial }: { initial: IntegrationAlert[] }) {
  const [alerts, setAlerts] = useState(initial), [pending, setPending] = useState(false), [note, setNote] = useState("");
  const rows = alerts.length ? alerts : [{ provider: "cj", status: "ok", message: "", failing_since: null, last_failure_at: null, last_ok_at: null, alerted_at: null } as IntegrationAlert];
  async function check() {
    setPending(true); setNote("");
    try {
      const r = await fetch("/api/platform/integrations", { method: "POST" }), data = await r.json();
      if (!r.ok) throw Error(data.error || "Couldn't run the check.");
      setAlerts(data.alerts);
      setNote([data.result.ok ? "CJ answered normally." : data.result.message, data.domains && (data.domains.open ? "Domains can be bought." : `Domains are off sale. ${data.domains.message ?? ""}`)].filter(Boolean).join(" "));
    } catch (e) { setNote(e instanceof Error ? e.message : "Please try again."); }
    finally { setPending(false); }
  }
  return (
    <section id="integrations" className="platform-feature-history integration-health" aria-labelledby="integrations-heading">
      <header>
        <div>
          <span className="eyebrow">INTEGRATION HEALTH</span>
          <h2 id="integrations-heading"><Activity size={20} />Platform connections</h2>
        </div>
        <Button type="button" variant="outline" className="action-btn is-accent" disabled={pending} onClick={() => void check()}><RefreshCw size={15} className={pending ? "spin" : undefined} />{pending ? "Checking…" : "Check now"}</Button>
      </header>
      <p className="platform-history-empty">
        These run on one platform key for every workspace. If one stops working (a disabled API key, revoked access), you get an email at most once a day, a banner across the admin, and the details here. The daily job checks each one even on days with no orders.
      </p>
      <div className="platform-history-list">
        {rows.map((a) => (
          <article key={a.provider} className={a.status === "failing" ? "is-failing" : undefined}>
            <span className={a.status === "failing" ? "is-off" : "is-on"}>{a.status === "failing" ? <><CircleAlert size={13} />Failing</> : <><CircleCheck size={13} />Working</>}</span>
            <div>
              <strong>{NAMES[a.provider] ?? a.provider}</strong>
              {a.status === "failing"
                ? <p>{a.message} · failing since {when(a.failing_since)}{a.alerted_at ? ` · emailed ${when(a.alerted_at)}` : ""}</p>
                : <p>{a.last_ok_at ? `Last worked ${when(a.last_ok_at)}` : "No calls recorded yet. Press Check now."}</p>}
            </div>
          </article>
        ))}
      </div>
      {note && <p role="status" className="integration-health-note">{note}</p>}
    </section>
  );
}
