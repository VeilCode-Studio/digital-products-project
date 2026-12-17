"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarX2, Globe, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export type ExpiredKind = "trial" | "subscription" | "hold";
const copy: Record<ExpiredKind, { title: string; text: string }> = {
  trial: { title: "Your free trial has ended", text: "Choose a plan to bring your stores back online and keep selling." },
  subscription: { title: "Your subscription has ended", text: "Renew your plan to bring your stores back online and keep selling." },
  hold: { title: "Selling is paused", text: "A billing payment is being reviewed, so your stores are offline for now. Contact support if you need help." },
};
/** Shown once per sign-in when the workspace's trial or subscription has ended and its stores are offline. */
export function SubscriptionExpiredDialog({ kind, storeId }: { kind: ExpiredKind; storeId: string }) {
  const key = `vc-expired-${storeId}`;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    // Read after mount: sessionStorage does not exist on the server.
    const timer = setTimeout(() => {
      try { if (!sessionStorage.getItem(key)) setOpen(true); } catch { setOpen(true); }
    }, 0);
    return () => clearTimeout(timer);
  }, [key]);
  function close() {
    try { sessionStorage.setItem(key, "1"); } catch {}
    setOpen(false);
  }
  const { title, text } = copy[kind];
  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!next) close(); }}>
      <AlertDialogContent positioning="viewport" className="billing-dialog expired-dialog">
        <span className="billing-dialog-icon is-error" aria-hidden="true"><CalendarX2 size={26} /></span>
        <AlertDialogTitle className="billing-dialog-title">{title}</AlertDialogTitle>
        <AlertDialogDescription className="billing-dialog-text">{text}</AlertDialogDescription>
        <ul className="expired-dialog-list">
          <li><Globe size={16} aria-hidden="true" /><span><strong>Your stores are offline.</strong> Visitors see an unavailable page until you are back on a plan.</span></li>
          <li><ShieldCheck size={16} aria-hidden="true" /><span><strong>Everything is saved.</strong> Your products, designs and orders are untouched, and customers can still download what they bought.</span></li>
        </ul>
        <div className="billing-dialog-actions">
          {kind !== "hold" && (
            <Button className="billing-dialog-primary" render={<Link href="/admin/billing" onClick={close} />} nativeButton={false}>
              Choose a plan
              <ArrowUpRight size={16} />
            </Button>
          )}
          <AlertDialogCancel className="billing-dialog-close" variant="ghost">Not now</AlertDialogCancel>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
