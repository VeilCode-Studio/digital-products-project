import { Star } from "lucide-react";
import { CUT, VERIFIED, type PlacedReview } from "@/lib/review-refs";
import "./placed-review.css";

// A buyer's published review in a shop's own blocks and pop-ups: their words, stars and name exactly as they
// gave them, the cut marked, and the way to the full review.

export function ReviewWords({ review }: { review: PlacedReview }) {
  return <>
    <span className="placed-review-stars" role="img" aria-label={`Rated ${review.rating} out of 5`}>
      {[1, 2, 3, 4, 5].map((value) => <Star key={value} size={16} aria-hidden="true" fill={value <= review.rating ? "currentColor" : "none"} />)}
    </span>
    <blockquote>
      {review.title && <strong className="placed-review-title">{review.title}</strong>}
      {review.text && <span className="placed-review-text">{review.before && `${CUT} `}{review.text}{review.after && ` ${CUT}`}</span>}
    </blockquote>
  </>;
}
export function ReviewBy({ review, href }: { review: PlacedReview; href?: string }) {
  return <span className="placed-review-by">
    <strong>{review.name}</strong><span>{VERIFIED}</span>
    <a href={href}>{review.before || review.after ? "Read the full review" : "See it on the product page"}</a>
  </span>;
}
