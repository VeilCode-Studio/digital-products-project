"use client";
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Star } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cutTo, placeReview, reviewText, splitSentences, VERIFIED, type ReviewRef, type UsableReview } from "@/lib/review-refs";
import "./review-picker.css";

// Choosing a buyer's review for a homepage block, a pop-up or an email. The merchant picks a review and may keep
// only some neighbouring sentences of it; there is nowhere to type.

type Usable = { reviews: UsableReview[] | null; failed: boolean };
const NOTHING: Usable = { reviews: null, failed: false };
let known = NOTHING, asked = 0;
const listeners = new Set<() => void>();
const publish = (next: Usable) => { known = next; listeners.forEach((listener) => listener()); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
/** The reviews this workspace may use, shared by every picker and preview on the page. null while loading. */
export function useUsableReviews(wanted = true): Usable {
  const usable = useSyncExternalStore(subscribe, () => known, () => NOTHING);
  useEffect(() => {
    // Asked for again when an editor opens later, so a review published or withdrawn meanwhile is right.
    if (!wanted || Date.now() - asked < 10_000) return;
    asked = Date.now();
    fetch("/api/admin/reviews").then(async (response) => {
      if (!response.ok) throw new Error();
      publish({ reviews: (await response.json()).reviews, failed: false });
    }).catch(() => { asked = 0; publish({ ...known, failed: known.reviews === null }); });
  }, [wanted]);
  return usable;
}

const Stars = ({ rating }: { rating: number }) => <span className="rp-stars" role="img" aria-label={`${rating} out of 5`}>
  {[1, 2, 3, 4, 5].map((value) => <Star key={value} size={14} aria-hidden="true" fill={value <= rating ? "currentColor" : "none"} />)}
</span>;

export function ReviewPicker({ value, onChange, allowed, usable, label = "Buyer's review" }: {
  value: ReviewRef | null; onChange: (ref: ReviewRef | null) => void;
  /** Which reviews fit this place, such as only this storefront's products. */
  allowed?: (review: UsableReview) => boolean;
  usable: ReturnType<typeof useUsableReviews>;
  label?: string;
}) {
  const [open, setOpen] = useState(false), name = useId();
  const choices = (usable.reviews ?? []).filter((review) => !allowed || allowed(review));
  const review = value ? choices.find((choice) => choice.id === value.id) : undefined;
  const placed = value && placeReview(value, review);
  const sentences = review?.body ? splitSentences(review.body) : [];
  const from = value?.start === undefined ? 0 : sentences.findIndex((s) => s.start === value.start);
  const to = value?.end === undefined ? sentences.length - 1 : sentences.findIndex((s) => s.end === value.end);
  const toggle = (at: number) => {
    if (!review) return;
    if (at < from) onChange(cutTo(review, at, to));
    else if (at > to) onChange(cutTo(review, from, at));
    else if (from !== to) onChange(at === from ? cutTo(review, from + 1, to) : cutTo(review, from, to - 1));
  };
  return <div className="rp" role="group" aria-labelledby={name}>
    <span className="rp-label" id={name}>{label}</span>
    {!value ? <button type="button" className="rp-choose" onClick={() => setOpen(true)}>Use a buyer&apos;s review</button>
      : <div className="rp-chosen">
        {placed && review ? <>
          <span className="rp-top"><Stars rating={placed.rating} />{review.productName}</span>
          {placed.title && <strong>{placed.title}</strong>}
          {placed.text && <p className="rp-text">{reviewText(placed)}</p>}
          <small>{placed.name} · {VERIFIED}</small>
          {sentences.length > 1 && <details>
            <summary>Shorten it</summary>
            <p className="rp-hint">Keep one or more sentences in a row. The cut is marked, and the stars and link to the full review stay.</p>
            {sentences.map((sentence, at) => {
              const on = at >= from && at <= to;
              return <label key={sentence.start}><input type="checkbox" checked={on} disabled={on && (from === to || (at !== from && at !== to))} onChange={() => toggle(at)} /><span>{sentence.text}</span></label>;
            })}
          </details>}
        </> : <p role="status">{usable.failed ? "Reviews couldn't load. Your choice is kept; reload to see it." : usable.reviews === null ? "Loading the review…" : "This review can't be used here any more, so nothing shows. It was hidden, withdrawn, changed or refunded, its product isn't published, or the buyer said no. Choose another."}</p>}
        <span className="rp-actions"><button type="button" onClick={() => setOpen(true)}>Choose another</button><button type="button" onClick={() => onChange(null)}>Remove</button></span>
      </div>}
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="rp-dialog">
        <DialogTitle>Choose a review</DialogTitle>
        <DialogDescription>Published reviews from verified purchases, where the buyer said yes to marketing. Shown word for word.</DialogDescription>
        {usable.reviews === null ? <p role="status">{usable.failed ? "Reviews couldn't load. Try again in a moment." : "Loading reviews…"}</p>
          : choices.length ? <ul>{choices.map((choice) => <li key={choice.id}><button type="button" onClick={() => { onChange({ id: choice.id }); setOpen(false); }}>
            <span className="rp-top"><Stars rating={choice.rating} />{choice.productName}</span>
            {choice.title && <strong>{choice.title}</strong>}
            {choice.body && <span className="rp-words">{choice.body}</span>}
            <small>{choice.name}</small>
          </button></li>)}</ul>
            : <p>No reviews can be used here yet. A review needs to be published, from a verified purchase of a product this store sells, with a yes from the buyer. <Link href="/admin/reviews">See your reviews</Link></p>}
      </DialogContent>
    </Dialog>
  </div>;
}
