"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw } from "lucide-react";

/** Calls the CJ ordering API, with its own words when it refuses. */
export async function cjApi<T>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch("/api/admin/fulfillment/cj", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "CJ couldn't be reached. Please try again.");
  return data as T;
}

/** Asks CJ for tracking and delivery on every CJ order now, instead of waiting for the daily check. */
export function CjSyncButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  return <div className="cj-sync">
    <button type="button" className="button secondary small" disabled={pending} onClick={async () => {
      setPending(true); setMessage(null);
      try {
        const result = await cjApi<{ checked: number; shipped: number; delivered: number; skipped?: string }>({ action: "sync" });
        setMessage({ text: result.skipped ? "CJ isn't connected in this environment."
          : !result.checked ? "No CJ orders to check." : `Checked ${result.checked} CJ order${result.checked === 1 ? "" : "s"}: ${result.shipped} shipped, ${result.delivered} delivered.`, failed: false });
        router.refresh();
      } catch (error) { setMessage({ text: (error as Error).message, failed: true }); } finally { setPending(false); }
    }}>{pending ? <Loader2 className="spin" size={14} /> : <RefreshCw size={14} />}{pending ? "Checking CJ…" : "Check CJ for tracking"}</button>
    {message && <p role="status" className={message.failed ? "form-error" : "muted"}>{message.text}</p>}
  </div>;
}
