"use client";
import { useCallback, useRef, useState, type ReactNode } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { monaSans } from "@/app/studio-fonts";
import type { DeliveryAsk, DeliveryCorrection } from "@/lib/delivery-text";
import "@/app/admin/profit.css";

// Typed delivery prices that differ from the real one, shown before a save or a publish (lib/delivery-check.ts).
// The merchant accepts, changes or refuses each correction; their words never change on their own.

/** The server's "look at this text first" answer, or null for any other. */
export function deliveryAsk(status: number, data: { error_code?: string; delivery?: DeliveryAsk[] }): DeliveryAsk[] | null {
  return status === 409 && data.error_code === "DELIVERY_TEXT" && data.delivery?.length ? data.delivery : null;
}
/** What to say when a save went through but a corrected text on another product didn't. */
export const deliveryTextFailed = (count?: number) => count ? `The delivery text on ${count === 1 ? "one product" : `${count} products`} couldn't be corrected. Save again to try once more.` : "";

const list = new Intl.ListFormat("en", { type: "conjunction" });

/** Asks about the texts. Resolves to the corrections agreed to, none to keep the text, or false to go back. */
export function useDeliveryText() {
  // The question stays in place while the dialog closes, so it never reads as an empty one.
  const [open, setOpen] = useState(false), [asking, setAsking] = useState<{ asks: DeliveryAsk[]; publish: boolean } | null>(null), [typed, setTyped] = useState<Record<string, string>>({});
  const answer = useRef<((choice: false | DeliveryCorrection[]) => void) | null>(null);
  const settle = (choice: false | DeliveryCorrection[]) => { answer.current?.(choice); answer.current = null; setOpen(false); };
  const ask = useCallback((asks: DeliveryAsk[], publish = false) => new Promise<false | DeliveryCorrection[]>((resolve) => {
    answer.current?.(false); answer.current = resolve; setTyped({}); setAsking({ asks, publish }); setOpen(true);
  }), []);
  const asks = asking?.asks ?? [], total = asks.reduce((sum, entry) => sum + entry.items.length, 0), prices = [...new Set(asks.map((entry) => entry.price))];
  const keyOf = (productId: string, path: (string | number)[]) => `${productId}:${path.join(".")}`;
  const rows = asks.flatMap((entry) => entry.items.map((item) => ({ ...item, productId: entry.productId, now: typed[keyOf(entry.productId, item.path)] ?? item.now })));
  const go = asking?.publish ? "publish" : "save";
  const dialog: ReactNode = <AlertDialog open={open} onOpenChange={(next) => { if (!next) settle(false); }}>
    <AlertDialogContent className={`${monaSans.variable} confirm-dialog pc-dialog`}>
      <AlertDialogHeader><AlertDialogTitle>{total === 1 ? "This text gives a different delivery price" : `${total} texts give a different delivery price`}</AlertDialogTitle>
        <AlertDialogDescription>{prices.length === 1 ? `US delivery is ${prices[0]}${asks.length === 1 ? ` for ${asks[0].name}` : ` for ${asks.length > 4 ? `these ${asks.length} products` : list.format(asks.map((entry) => entry.name))}`}.` : "Your delivery settings charge something else for these products."} Shoppers only see the price from your settings, so {total === 1 ? "this text is" : "these texts are"} hidden from them until {total === 1 ? "it matches" : "they match"}.</AlertDialogDescription></AlertDialogHeader>
      <div className="pc-dialog-body dt-list">{asks.map((entry) => <section key={entry.productId} aria-label={entry.name}>
        {asks.length > 1 && <h3>{entry.name}{prices.length > 1 && <small>Delivery is {entry.price}</small>}</h3>}
        {entry.items.map((item) => {
          const key = keyOf(entry.productId, item.path), value = typed[key] ?? item.now, id = `dt-${key.replace(/[^\w-]/g, "-")}`;
          const field = { id, value, maxLength: item.max, "aria-describedby": `${id}-was`, onChange: (event: { target: { value: string } }) => setTyped((now) => ({ ...now, [key]: event.target.value })) };
          return <div key={key} className="dt-item">
            <p id={`${id}-was`}><b>{item.where}</b> says “{item.was}”</p>
            <label htmlFor={id}>Change it to</label>
            {item.max > 100 ? <textarea {...field} rows={value.length > 90 ? 3 : 2} /> : <input {...field} type="text" />}
            {!value.trim() && <small className={item.required ? "is-problem" : undefined}>{item.required ? "This part of the page needs some words." : "Left empty, this text is removed."}</small>}
          </div>;
        })}
      </section>)}</div>
      <AlertDialogFooter className="dt-actions">
        <AlertDialogCancel className="button secondary">Go back</AlertDialogCancel>
        <AlertDialogAction type="button" className="button secondary" onClick={(event) => { event.preventDefault(); settle([]); }}>Keep my text and {go}</AlertDialogAction>
        <AlertDialogAction type="button" className="button primary" disabled={rows.some((row) => row.required && !row.now.trim())}
          onClick={(event) => { event.preventDefault(); settle(rows.map(({ productId, path, was, now }) => ({ productId, path, was, now }))); }}>Correct and {go}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
  return { ask, dialog };
}
