"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { PausedSender } from "@/lib/email-senders";

/** Platform controls: shops stopped for bounces or spam reports, which only the platform owner can let send again. */
export function PausedSenders({ senders }: { senders: PausedSender[] }) {
  const router = useRouter();
  const [asking, setAsking] = useState<PausedSender | null>(null);
  const [pending, setPending] = useState(false);
  const resume = async (sender: PausedSender) => {
    setPending(true);
    const response = await fetch("/api/admin/email-sender", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "resume", id: sender.id }) }).catch(() => null);
    const data = await response?.json().catch(() => ({}));
    setPending(false);
    if (!response?.ok) { toast.error(data?.error || "Something went wrong. Please try again."); return; }
    toast.success("Sending resumed", { description: sender.address });
    router.refresh();
  };
  return (
    <section className="workspace-panel" aria-labelledby="paused-senders-title">
      <div className="panel-heading"><h2 id="paused-senders-title">Paused marketing senders <span className="count">{senders.length}</span></h2></div>
      <div className="table-scroll"><table className="sl-table">
        <thead><tr><th>Shop</th><th>Last 14 days</th><th><span className="sl-sr">Actions</span></th></tr></thead>
        <tbody>{senders.map((s) => <tr key={s.id}>
          <td><strong>{s.shop}</strong><small>{s.address}</small></td>
          <td>{s.sent} sent<small>{s.bounced} bounced, {s.complained} marked as spam</small></td>
          <td className="sl-actions"><button type="button" className="button secondary small" disabled={pending} onClick={() => setAsking(s)}>Resume sending</button></td>
        </tr>)}</tbody>
      </table></div>
      <AlertDialog open={!!asking} onOpenChange={(open) => !open && setAsking(null)}>
        <AlertDialogContent className="confirm-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Let {asking?.shop} send again?</AlertDialogTitle>
            <AlertDialogDescription>Its bounce and spam counts start over, and so does its daily limit. Only do this once you know where its list came from.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="button secondary">Cancel</AlertDialogCancel>
            <AlertDialogAction className="button primary" onClick={() => { if (asking) void resume(asking); setAsking(null); }}>Resume sending</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
