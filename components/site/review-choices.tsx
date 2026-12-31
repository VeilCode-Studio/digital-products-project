"use client";
import { useState } from "react";
import { Check, Star } from "lucide-react";

/** Asks in the exact words of what happens, with the exact name shoppers would see. Neither answer is chosen for them. */
export function MarketingQuestion({ shop, name, value, onChange }: { shop: string; name: string; value: boolean | null; onChange: (answer: boolean) => void }) {
  return <fieldset className="vc-review-ask">
    <legend>May {shop} also use this review in its marketing?</legend>
    <p>That means showing your review, its stars and the name {name.trim() ? <>“{name.trim()}”</> : "you typed above"} on its homepage and other pages, in pop-ups and in emails to its customers. It would be word for word. If they shorten it, the cut is marked and your star rating stays.</p>
    <label><input type="radio" name="marketing" checked={value === true} onChange={() => onChange(true)} /><span>Yes, they may use it</span></label>
    <label><input type="radio" name="marketing" checked={value === false} onChange={() => onChange(false)} /><span>No, only on the product page</span></label>
  </fieldset>;
}

export async function sendReview(body: Record<string, unknown>) {
  const response = await fetch("/api/reviews", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
}

/** Takes the review back, after asking once more on the page. */
export function WithdrawReview({ token }: { token: string }) {
  const [asking, setAsking] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const withdraw = async () => {
    setBusy(true); setError("");
    try { await sendReview({ action: "withdraw", token }); window.location.reload(); }
    catch (failure) { setError((failure as Error).message); setBusy(false); }
  };
  return <div className="vc-review-withdraw">
    {asking ? <div role="group" aria-label="Withdraw your review">
      <p>Withdraw your review? It comes off the shop&apos;s website and pop-ups, isn&apos;t used in new emails, and your words and name are deleted. Emails already sent can&apos;t be called back.</p>
      <button type="button" className="vc-button" disabled={busy} onClick={withdraw}>{busy ? "Withdrawing…" : "Yes, withdraw it"}</button>
      <button type="button" className="vc-review-link" disabled={busy} onClick={() => setAsking(false)}>Keep it</button>
    </div> : <button type="button" className="vc-review-link" onClick={() => setAsking(true)}>Withdraw my review</button>}
    {error && <p className="vc-gift-error" role="alert">{error}</p>}
  </div>;
}

export type SentReview = { rating: number; title: string | null; body: string | null; name: string; status: "approved" | "hidden"; marketing: boolean | null };
/** What someone finds on their review link once the shop has read their review. */
export function ReviewSent({ token, shop, productName, review }: { token: string; shop: string; productName: string; review: SentReview }) {
  const [answer, setAnswer] = useState(review.marketing), [saved, setSaved] = useState(review.marketing);
  const [busy, setBusy] = useState(false), [done, setDone] = useState(false), [error, setError] = useState("");
  const live = review.status === "approved", words = !!(review.title || review.body);
  const save = async () => {
    setBusy(true); setError("");
    try { await sendReview({ action: "marketing", token, marketing: answer, name: review.name }); setSaved(answer); setDone(true); }
    catch (failure) { setError((failure as Error).message); }
    setBusy(false);
  };
  return <>
    <p className="vc-eyebrow">Your review</p>
    <h1 className="vc-heading">{live ? "Thanks, your review is live." : "Your review isn't showing."}</h1>
    <p className="vc-body">{live ? `It's on the ${productName} page, where it helps other people decide.` : `${shop} has your review of ${productName} but isn't showing it at the moment.`}</p>
    <figure className="vc-review-mine">
      <span className="vc-stars" role="img" aria-label={`Rated ${review.rating} out of 5`}>{[1, 2, 3, 4, 5].map((value) => <Star key={value} size={18} aria-hidden="true" fill={value <= review.rating ? "currentColor" : "none"} />)}</span>
      {review.title && <strong>{review.title}</strong>}
      {review.body && <blockquote>{review.body}</blockquote>}
      <figcaption>{review.name}</figcaption>
    </figure>
    {live && words && <form className="vc-review-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <MarketingQuestion shop={shop} name={review.name} value={answer} onChange={(value) => { setAnswer(value); setDone(false); }} />
      {error && <p className="vc-gift-error" role="alert">{error}</p>}
      <button type="submit" className="vc-button" disabled={busy || answer === null || answer === saved}>{busy ? "Saving…" : "Save my answer"}</button>
      <p className="vc-gift-fine" role="status">{done ? <><Check size={14} aria-hidden="true" /> Saved. {saved ? "The shop may use your review." : "The shop can no longer use your review in its marketing."}</> : ""}</p>
    </form>}
    <WithdrawReview token={token} />
  </>;
}
