"use client";
import { useRef, useState } from "react";
import { Ban, Check, Copy, Send, ShoppingCart, Truck } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

/** Copies text and says how it went, in words as well as an icon, then clears itself. */
export function useCopy() {
  const [state, setState] = useState<"copied" | "failed" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  return {
    state, text: state === "copied" ? "Copied" : state === "failed" ? "Couldn't copy. Select the text instead." : "",
    copy: async (value: string) => {
      clearTimeout(timer.current);
      try { await navigator.clipboard.writeText(value); setState("copied"); } catch { setState("failed"); }
      timer.current = setTimeout(() => setState(null), 2000);
    },
  };
}

/** Click to copy one value, for pasting into a supplier's checkout form. */
export function CopyField({ label, value }: { label: string; value: string }) {
  const { state, text, copy } = useCopy();
  return <><button type="button" className="copy-field" onClick={() => void copy(value)} aria-label={`Copy ${label}`}><span className="copy-field-label">{label}</span><span className="copy-field-value">{state === "failed" ? text : value}</span>{state === "copied" ? <Check size={14} /> : <Copy size={14} />}</button><span className="sr-only" role="status">{text}</span></>;
}

export type Delay = { shipBy: string; originalShipBy: string; notices: number };
export type Tracking = { number: string | null; carrier: string | null; url: string | null; emailed: boolean };

const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Emails the customer a new ship-by date with a link to cancel for a full refund. */
export function DelayNoticeForm({ delay, pending, onSend }: { delay: Delay; pending: boolean; onSend: (fields: { shipBy: string; reason: string }) => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const earliest = addDays(delay.shipBy > today ? delay.shipBy : today, 1);
  const [shipBy, setShipBy] = useState(addDays(earliest, 6));
  const needsConsent = delay.notices > 0 || daysBetween(delay.originalShipBy, shipBy) > 30;
  return <form className="fulfil-form" onSubmit={(event) => {
    event.preventDefault();
    onSend({ shipBy, reason: String(new FormData(event.currentTarget).get("reason") ?? "") });
  }}>
    <label>New ship-by date<input type="date" name="shipBy" required min={earliest} max={addDays(today, 120)} value={shipBy} onChange={(event) => setShipBy(event.target.value)} /></label>
    <label>Reason <span className="optional">Optional, shown to the customer</span><textarea name="reason" maxLength={300} rows={2} placeholder="Our supplier is restocking this colour." /></label>
    <span className="field-help">{needsConsent
      ? (delay.notices > 0 ? "This is a second delay" : "This is more than 30 days after the original promise") + ", so the customer must agree to wait. The email asks them to reply; if they don't by the new date, cancel and refund the order."
      : "The email offers a full refund. If the customer is happy to wait, they don't need to reply."}</span>
    <button className="button secondary small" disabled={pending}><Send size={14} />{pending ? "Sending…" : "Email delay notice"}</button>
  </form>;
}

/** Confirms a cancellation; stays open while it saves so the owner sees it finish. */
export function CancelOrderDialog({ open, onOpenChange, orderRef, customer, total, giftCard = null, free = false, pending, onConfirm, returnFocus }: {
  open: boolean; onOpenChange: (open: boolean) => void; orderRef: string; customer: string; total: string | null;
  /** What a gift card paid, to go back on it. */
  giftCard?: string | null;
  /** No card payment was taken, so Stripe has nothing to refund. */
  free?: boolean;
  pending: boolean; onConfirm: (refund: boolean) => void; returnFocus: React.RefObject<HTMLButtonElement | null>;
}) {
  const keepRef = useRef<HTMLButtonElement>(null);
  const [refund, setRefund] = useState(true);
  const nothing = free && !giftCard;
  const choice = nothing ? "Email the customer. They paid nothing, so there's nothing to refund."
    : free ? `Put ${giftCard} back on the gift card and email the customer`
      : `Refund ${total ?? "the full payment"} now${giftCard ? `, put ${giftCard} back on the gift card` : ""} and email the customer`;
  const action = refund && !nothing ? "Cancel and refund" : "Cancel order";
  return <AlertDialog open={open} onOpenChange={(next) => { if (!pending) onOpenChange(next); }}>
    <AlertDialogContent className="confirm-dialog" initialFocus={keepRef} finalFocus={returnFocus}>
      <div className="confirm-dialog-icon danger" aria-hidden="true"><Ban size={22} /></div>
      <AlertDialogHeader>
        <AlertDialogTitle>Cancel order {orderRef}?</AlertDialogTitle>
        <AlertDialogDescription>
          {customer ? `${customer}'s order` : "This order"} moves to Cancelled and can&apos;t be shipped from here. If you&apos;ve ordered it from your supplier, cancel that order too.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <label className="fulfil-check confirm-dialog-option"><input type="checkbox" checked={refund} disabled={pending} onChange={(event) => setRefund(event.target.checked)} /> {choice}</label>
      <AlertDialogFooter>
        <AlertDialogCancel ref={keepRef} className="button secondary" disabled={pending}>Keep order</AlertDialogCancel>
        <AlertDialogAction type="button" className="button danger" disabled={pending} onClick={() => onConfirm(refund)} aria-label={pending ? "Cancelling order" : action}><Ban size={15} />{pending ? "Cancelling…" : action}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}

/** Records an order placed with a supplier by hand: its number and what it cost. */
export function SupplierOrderForm({ pending, onSave }: { pending: boolean; onSave: (fields: Record<string, unknown>) => void }) {
  return <form className="fulfil-form" onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onSave({ supplierRef: form.get("supplierRef"), supplierCost: form.get("supplierCost") });
  }}>
    <div className="fulfil-fields">
      <label>Supplier order number <span className="optional">Optional</span><input name="supplierRef" maxLength={200} autoComplete="off" placeholder="e.g. AliExpress order 8123…" /></label>
      <label>What you paid the supplier <span className="optional">Optional, incl. their shipping</span><input name="supplierCost" type="number" inputMode="decimal" min={0} step="0.01" placeholder="e.g. 14.80" /></label>
    </div>
    <button className="button primary small" disabled={pending}><ShoppingCart size={14} />{pending ? "Saving…" : "Mark as ordered"}</button>
  </form>;
}

/** Adds or changes tracking. Adding it marks the order as shipped. */
export function TrackingForm({ tracking, shipped, pending, onSave }: { tracking: Tracking; shipped: boolean; pending: boolean; onSave: (fields: Record<string, unknown>, notify: boolean) => void }) {
  return <form className="fulfil-form" onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget), notify = form.get("notify") === "on";
    onSave({ carrier: form.get("carrier"), trackingNumber: form.get("trackingNumber"), trackingUrl: form.get("trackingUrl"), notify }, notify);
  }}>
    <div className="fulfil-fields">
      <label>Tracking number<input name="trackingNumber" defaultValue={tracking.number ?? ""} required maxLength={100} autoComplete="off" /></label>
      <label>Carrier <span className="optional">Optional</span><input name="carrier" defaultValue={tracking.carrier ?? ""} maxLength={60} placeholder="e.g. USPS, Cainiao, YunExpress" /></label>
    </div>
    <label>Tracking link <span className="optional">Optional</span><input name="trackingUrl" type="url" defaultValue={tracking.url ?? ""} maxLength={2000} placeholder="https://" /></label>
    <span className="field-help">No link? We&apos;ll send a 17TRACK link, which follows most AliExpress and CJ shipments.</span>
    <label className="fulfil-check"><input type="checkbox" name="notify" defaultChecked /> Email the customer their tracking link</label>
    <button className="button primary small" disabled={pending}><Truck size={14} />{pending ? "Saving…" : shipped ? "Update tracking" : "Mark as shipped"}</button>
  </form>;
}
