"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, RefreshCw, TriangleAlert } from "lucide-react";
import { PRINTFUL_STATUS_LABELS } from "@/lib/printful-shared";

/** What each Printful state means for the owner, in one line. */
const NOTES: Record<string, string> = {
  queued: "PodStore is sending this order to Printful now.",
  draft: "You approve each order before Printful charges you. Send it when you're ready.",
  error: "Printful didn't take this order. Fix what it says below, then retry.",
  failed: "Printful didn't take this order. Fix what it says below, then retry.",
  inreview: "Printful is checking the artwork. Nothing to do yet.",
  pending: "Printful has it and will print it. Tracking arrives here by itself.",
  onhold: "Printful paused this order. Check your Printful account for the reason.",
  inprocess: "Being printed. Tracking arrives here by itself once it ships.",
  partial: "Part of the order has shipped; the rest follows.",
  fulfilled: "Printful shipped it. The customer has their tracking.",
  canceled: "Cancelled at Printful.",
};

/**
 * The Printful side of a physical order, on its Fulfilment card: where it is at Printful, and the one action it
 * needs (send a held order, retry a refused one, or check for news). Talks to the same API as the Printful app.
 */
export function PrintfulOrderPanel({ orderId, status, error, printfulId }: { orderId: string; status: string; error: string | null; printfulId: number | null }) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const problem = status === "error" || status === "failed";
  const tone = problem ? "is-problem" : status === "draft" || status === "onhold" ? "is-waiting" : status === "fulfilled" ? "is-done" : "is-moving";

  async function act(action: "approve" | "retry" | "sync") {
    setPending(action); setMessage(null);
    try {
      const response = await fetch("/api/admin/printful", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, orderId }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Printful couldn't be reached. Please try again.");
      router.refresh();
    } catch (failure) { setMessage(failure instanceof Error ? failure.message : "Printful couldn't be reached."); }
    finally { setPending(null); }
  }

  return <div className={`pf-fulfil ${tone}`}>
    <div className="pf-fulfil-head">
      <span className="pf-fulfil-by">Printful{printfulId ? <small> #{printfulId}</small> : null}</span>
      <span className="pf-fulfil-status">{PRINTFUL_STATUS_LABELS[status] ?? status}</span>
    </div>
    <p className="pf-fulfil-note">{NOTES[status] ?? "Printful is handling this order."}</p>
    {problem && error && <p className="pf-fulfil-error"><TriangleAlert size={14} aria-hidden="true" /> {error}</p>}
    {message && <p className="form-error" role="alert">{message}</p>}
    <div className="pf-fulfil-actions">
      {status === "draft" && <button type="button" className="button primary small" disabled={!!pending} onClick={() => void act("approve")}>{pending === "approve" ? <Loader2 className="spin" size={15} /> : <Check size={15} />} Send to Printful</button>}
      {problem && <button type="button" className="button primary small" disabled={!!pending} onClick={() => void act("retry")}>{pending === "retry" ? <Loader2 className="spin" size={15} /> : <RefreshCw size={15} />} Retry</button>}
      {printfulId && !problem && status !== "draft" && status !== "fulfilled" && status !== "canceled" && <button type="button" className="button secondary small" disabled={!!pending} onClick={() => void act("sync")}>{pending === "sync" ? <Loader2 className="spin" size={15} /> : <RefreshCw size={15} />} Check for updates</button>}
    </div>
  </div>;
}
