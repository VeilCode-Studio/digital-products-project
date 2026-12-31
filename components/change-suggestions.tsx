"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Bot, Check, Loader2, PencilLine, X } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { deliveryAsk, useDeliveryText } from "@/components/delivery-text";
import type { DeliveryAsk, DeliveryCorrection } from "@/lib/delivery-text";
import { profitAsk, useProfitConfirm, type ProfitAsk } from "@/components/profit-check";
import { monaSans } from "@/app/studio-fonts";
import type { SuggestionDecision, SuggestionReview } from "@/lib/change-suggestions-shared";

const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

type Look = { profit: ProfitAsk; texts?: undefined } | { texts: DeliveryAsk[]; profit?: undefined };
/** Sends the decision. When approving could lose money, or contradict the delivery price, returns what the server wants looked at first; nothing has changed yet. */
export async function sendDecision(id: string, decision: "approve" | "decline" | "used", acknowledged = false, corrections?: DeliveryCorrection[]): Promise<Look | null> {
  const response = await fetch("/api/admin/suggestions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, decision, ...(acknowledged ? { acknowledged } : {}), ...(corrections ? { deliveryText: { corrections } } : {}) }) });
  const data = await response.json().catch(() => ({}));
  const texts = deliveryAsk(response.status, data), profit = profitAsk(response.status, data);
  if (texts) return { texts };
  if (profit) return { profit };
  if (!response.ok) throw new Error(data.error || "That didn't go through. Nothing was changed; please try again.");
  return null;
}

/** One change an assistant suggested to a live product. Nothing reaches shoppers until it's approved here. */
export function SuggestionCard({ review, onEdit, blocked, onDone }: {
  review: SuggestionReview;
  /** In the product's own editor: opens the change there, unsaved. */
  onEdit?: () => void;
  /** Why it can't be approved right now, such as unsaved edits. */
  blocked?: string;
  onDone?: () => void;
}) {
  const router = useRouter(), first = onEdit ? 3 : 6;
  const [all, setAll] = useState(false), [asking, setAsking] = useState<"approve" | "decline" | null>(null), [busy, setBusy] = useState(false);
  const added = review.lines.filter((line) => line.isNew).length, repriced = review.lines.filter((line) => line.was !== null).length;
  const touched = added || review.removed.length || review.lines.some((line) => line.was !== null || line.changes.length);
  const costed = review.lines.some((line) => line.cost !== null), shown = all ? review.lines : review.lines.slice(0, first);
  const stop = review.outOfDate ? "You changed this product after this was suggested. Decline it and ask your assistant for a new one." : blocked;

  const confirm = useProfitConfirm("free-shipping"), deliveryText = useDeliveryText();
  const decide = async (decision: "approve" | "decline") => {
    setBusy(true);
    try {
      let corrections: DeliveryCorrection[] | undefined;
      for (let look = await sendDecision(review.id, decision); look;) {
        setAsking(null);
        if (look.texts) {
          const agreed = await deliveryText.ask(look.texts);
          if (!agreed) { setBusy(false); return; }
          corrections = agreed;
          look = await sendDecision(review.id, decision, false, corrections);
          continue;
        }
        const answer = await confirm.ask(look.profit, `Update ${review.productName}?`, "Approve anyway");
        if (!answer) { setBusy(false); return; }
        look = await sendDecision(review.id, decision, answer === "go", corrections);
      }
      if (decision === "approve") {
        toast.success(`${review.productName} updated`, { description: review.googleOnly ? "Google gets the details the next time it reads your products." : "Shoppers see the change now." });
        // Fill in the supplier's costs for Margins. Never holds up the approval.
        void fetch("/api/admin/suppliers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "record-costs", productId: review.productId, changed: review.lines.filter((line) => line.changes.includes("supplier match")).map((line) => line.id) }) }).catch(() => {});
      } else toast.success("Suggestion declined", { description: "Your product stays as it was." });
      onDone?.(); router.refresh();
    } catch (failure) { toast.error((failure as Error).message); }
    setBusy(false); setAsking(null);
  };

  return <article className="cs-card">
    {confirm.dialog}{deliveryText.dialog}
    <header>
      <div><strong>{onEdit ? "A change waiting for your approval" : review.productName}</strong><small>Suggested by {review.assistant ?? "an assistant"} · {day.format(new Date(review.createdAt))}</small></div>
      <ul>{added > 0 && <li>{plural(added, "option")} added</li>}{review.removed.length > 0 && <li className="is-warn">{review.removed.length} removed</li>}{repriced > 0 && <li>{plural(repriced, "price")} changed</li>}{review.other.map((label) => <li key={label}>{label}</li>)}</ul>
    </header>
    {review.google.length > 0 && <p className="cs-google"><strong>For Google</strong> {review.google.join(" · ")}</p>}
    {review.note && <p className="cs-note"><Bot size={15} aria-hidden="true" /><span>{review.note}</span></p>}
    {!!touched && <div className="cs-table"><table>
      <thead><tr><th>Option</th><th>Price</th>{costed && <><th>Supplier cost</th><th>You keep</th></>}</tr></thead>
      <tbody>{shown.map((line) => <tr key={line.id}>
        <td><strong>{line.label}</strong><small>{line.isNew ? "New" : line.changes.length ? `Changed: ${line.changes.join(", ")}` : line.was !== null ? "New price" : "No change"}</small></td>
        <td>{money(line.price)}{line.was !== null && <small>was {money(line.was)}</small>}</td>
        {costed && <><td>{line.cost === null ? "—" : money(line.cost)}</td><td className={line.margin !== null && line.margin < 0.2 ? "is-low" : ""}>{line.keep === null ? "—" : <>{money(line.keep)}<small>{Math.round((line.margin ?? 0) * 100)}%</small></>}</td></>}
      </tr>)}</tbody>
    </table></div>}
    {review.lines.length > first && !!touched && <button type="button" className="cs-more" onClick={() => setAll((open) => !open)}>{all ? "Show fewer" : `Show all ${review.lines.length} options`}</button>}
    {review.removed.length > 0 && <p className="cs-warn"><AlertTriangle size={15} aria-hidden="true" /><span>Shoppers will no longer see: {review.removed.join(", ")}.</span></p>}
    {stop && <p className="cs-warn" role="status"><AlertTriangle size={15} aria-hidden="true" /><span>{stop}</span></p>}
    <footer>
      <button type="button" className="button primary small" disabled={busy || !!stop} onClick={() => setAsking("approve")}><Check size={15} aria-hidden="true" /> Approve</button>
      {onEdit ? <button type="button" className="button secondary small" disabled={busy || !!stop} onClick={onEdit}><PencilLine size={15} aria-hidden="true" /> Edit first</button>
        : <Link className="button secondary small" href={`/admin/products/${encodeURIComponent(review.productId)}#product`}><PencilLine size={15} aria-hidden="true" /> Open in editor</Link>}
      <button type="button" className="button secondary small" disabled={busy} onClick={() => setAsking("decline")}><X size={15} aria-hidden="true" /> Decline</button>
    </footer>
    <AlertDialog open={!!asking} onOpenChange={(open) => { if (!open && !busy) setAsking(null); }}>
      <AlertDialogContent className={`${monaSans.variable} cs-dialog`}>
        <AlertDialogHeader>
          <AlertDialogTitle>{asking === "decline" ? "Decline this suggestion?" : `Update ${review.productName}?`}</AlertDialogTitle>
          <AlertDialogDescription>{asking === "decline" ? "Your product stays as it is. Your assistant can suggest something else later." : `${review.googleOnly ? "Only Google and Pinterest get these details. Your product page doesn't change." : "Shoppers will see this straight away."}${review.removed.length ? ` ${plural(review.removed.length, "option")} will be removed.` : ""}`}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={busy} onClick={(event) => { event.preventDefault(); if (asking) void decide(asking); }}>{busy && <Loader2 className="spin" size={15} aria-hidden="true" />}{asking === "decline" ? "Decline" : "Approve and update"}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </article>;
}

/** Google details for several products: shoppers see no difference, so they can be approved together. */
function GoogleGroup({ reviews }: { reviews: SuggestionReview[] }) {
  const router = useRouter(), [asking, setAsking] = useState(false), [done, setDone] = useState<number | null>(null);
  const approve = async () => {
    setAsking(false); setDone(0);
    let failed = 0, reason = "";
    for (let at = 0; at < reviews.length; at += 3) {
      await Promise.all(reviews.slice(at, at + 3).map((review) => sendDecision(review.id, "approve").catch((error: Error) => { failed++; reason = error.message; })));
      setDone(Math.min(reviews.length, at + 3));
    }
    if (failed) toast.error(`${plural(failed, "product")} couldn't be updated`, { description: reason });
    if (failed < reviews.length) toast.success(`${plural(reviews.length - failed, "product")} updated`, { description: "Google gets the details the next time it reads your products." });
    setDone(null); router.refresh();
  };
  return <article className="cs-card">
    <header>
      <div><strong>Google details for {plural(reviews.length, "product")}</strong><small>Only Google and Pinterest get these. Your product pages don&apos;t change.</small></div>
      <button type="button" className="button primary small" disabled={done !== null} onClick={() => setAsking(true)}>{done === null ? <><Check size={15} aria-hidden="true" /> Approve all {reviews.length}</> : <><Loader2 className="spin" size={15} aria-hidden="true" /> {done} of {reviews.length}</>}</button>
    </header>
    <div className="cs-table cs-google-table"><table>
      <thead><tr><th>Product</th><th>What Google will be told</th><th><span className="cs-hidden">Decide</span></th></tr></thead>
      <tbody>{reviews.map((review) => <GoogleRow key={review.id} review={review} busy={done !== null} />)}</tbody>
    </table></div>
    <AlertDialog open={asking} onOpenChange={setAsking}>
      <AlertDialogContent className={`${monaSans.variable} cs-dialog`}>
        <AlertDialogHeader><AlertDialogTitle>Update {plural(reviews.length, "product")}?</AlertDialogTitle><AlertDialogDescription>Google and Pinterest get these details the next time they read your products. Shoppers see no difference.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={(event) => { event.preventDefault(); void approve(); }}>Approve all</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </article>;
}
function GoogleRow({ review, busy }: { review: SuggestionReview; busy: boolean }) {
  const router = useRouter(), [closing, setClosing] = useState(false);
  const decline = async () => {
    setClosing(true);
    try { await sendDecision(review.id, "decline"); toast.success("Suggestion declined", { description: "Your product stays as it was." }); router.refresh(); }
    catch (failure) { toast.error((failure as Error).message); setClosing(false); }
  };
  return <tr>
    <td><Link href={`/admin/products/${encodeURIComponent(review.productId)}#google`}>{review.productName}</Link></td>
    <td>{review.google.join(" · ")}{review.note && <small>{review.note}</small>}</td>
    <td><button type="button" className="cs-more" disabled={busy || closing} aria-label={`Decline ${review.productName}`} onClick={() => void decline()}>Decline</button></td>
  </tr>;
}

/** Everything waiting for the merchant, on Connections, and what was decided lately. */
export function SuggestionsPanel({ reviews, decisions = [] }: { reviews: SuggestionReview[]; decisions?: SuggestionDecision[] }) {
  if (!reviews.length && !decisions.length) return null;
  const google = reviews.filter((review) => review.googleOnly && !review.outOfDate), together = google.length > 1, single = together ? reviews.filter((review) => !google.includes(review)) : reviews;
  return <section className="workspace-panel cs-panel" id="suggestions">
    <div className="panel-heading"><div><h2>{reviews.length ? "Waiting for your approval" : "Suggested changes"}</h2><p>{reviews.length ? "Your assistants suggested these changes to products that are on sale. Shoppers see nothing until one is approved." : "Nothing is waiting. New suggestions from your assistants appear here."}</p></div></div>
    {reviews.length > 0 && <div className="cs-list">{together && <GoogleGroup reviews={google} />}{single.map((review) => <SuggestionCard key={review.id} review={review} />)}</div>}
    {decisions.length > 0 && <div className="cs-history">
      <h3>Recent decisions</h3>
      <ul>{decisions.map((entry) => <li key={entry.id}>
        <span className={entry.approved ? "is-yes" : "is-no"}>{entry.approved ? "Approved" : "Declined"}</span>
        <Link href={`/admin/products/${encodeURIComponent(entry.productId)}#product`}>{entry.productName}</Link>
        <small>{entry.by ? <><Bot size={13} aria-hidden="true" /> by {entry.by}</> : "by you"}{entry.at && ` · ${day.format(new Date(entry.at))}`}</small>
      </li>)}</ul>
    </div>}
  </section>;
}
