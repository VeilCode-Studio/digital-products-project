// A published review placed in a shop's marketing: a homepage block, a pop-up or an email. The place keeps a
// reference (which review, and which neighbouring sentences), never the words, so hiding or withdrawing the
// review takes it out of every place at once and nobody can reword it. Pure and client-safe; lib/review-marketing.ts
// decides which reviews may be used.

export type ReviewRef = {
  id: string;
  /** Shortened: from the start of one sentence to the end of the same or a later one, as positions in the review. */
  start?: number; end?: number;
  /** The text those positions were chosen in (textMark). If the buyer changed it since, nothing shows. */
  mark?: string;
};
/** A review the shop may use, as the pickers and assistants get it. No order, email or other personal details. */
export type UsableReview = {
  id: string; productId: string; productName: string; storefrontId: string | null;
  rating: number; title: string | null; body: string | null; name: string; createdAt: string;
};
/** What a shopper sees. `before` and `after` say where it was cut. */
export type PlacedReview = {
  id: string; productId: string; rating: number; title: string | null; text: string; before: boolean; after: boolean; name: string;
};
export const VERIFIED = "Verified purchase";
export const CUT = "[…]";
/** A typed name or place that borrows the mark only real purchases get. */
export const claimsVerified = (text: string) => /\bverified\b/i.test(text);

/** A short fingerprint of a review's text (FNV-1a). It only notices changes; nothing secret depends on it. */
export function textMark(text: string) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return `${(hash >>> 0).toString(36)}-${text.length}`;
}

const SHORT = /(?:^|[\s("'“‘])(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|approx|no|e\.g|i\.e|[a-z])\.$/i;
export type Sentence = { start: number; end: number; text: string };
/** A review's sentences, each an exact piece of it. A line break always ends one. */
export function splitSentences(body: string): Sentence[] {
  const found: Sentence[] = [];
  let from = 0;
  const add = (to: number) => {
    const piece = body.slice(from, to), start = from + (piece.length - piece.trimStart().length), end = from + piece.trimEnd().length;
    if (end > start) found.push({ start, end, text: body.slice(start, end) });
    from = to;
  };
  for (const match of body.matchAll(/\n+|[.!?…]+["'”’)\]]*(?=\s)|[。！？]+/g)) {
    const end = match.index + match[0].length;
    if (match[0] === "." && SHORT.test(body.slice(from, end))) continue;
    // "It was… fine" and "3 p.m. today" carry on: a new sentence doesn't start with a small letter.
    if (!match[0].startsWith("\n") && !/[。！？]/.test(match[0]) && /^[^\S\n]+\p{Ll}/u.test(body.slice(end))) continue;
    add(end);
  }
  add(body.length);
  return found;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A reference as saved or sent by a browser or an assistant; null when it isn't one. Anything else in it is dropped. */
export function parseReviewRef(value: unknown): ReviewRef | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { id, start, end, mark } = value as Record<string, unknown>;
  if (typeof id !== "string" || !UUID.test(id)) return null;
  if (start == null && end == null) return { id: id.toLowerCase() };
  if (!Number.isInteger(start) || !Number.isInteger(end) || (start as number) < 0 || (end as number) <= (start as number) || typeof mark !== "string" || mark.length > 20) return null;
  return { id: id.toLowerCase(), start: start as number, end: end as number, mark };
}
export const refKey = (ref: ReviewRef) => [ref.id, ref.start ?? "", ref.end ?? "", ref.mark ?? ""].join(":");

/** Neighbouring sentences `from` to `to` of a review, as a reference; the whole review when that is all of them. */
export function cutTo(review: Pick<UsableReview, "id" | "body">, from: number, to: number): ReviewRef {
  const body = review.body ?? "", sentences = splitSentences(body);
  if (!sentences[from] || !sentences[to] || (from <= 0 && to >= sentences.length - 1)) return { id: review.id };
  return { id: review.id, start: sentences[from].start, end: sentences[to].end, mark: textMark(body) };
}

/** The review as this place shows it, or null when it no longer can: changed text, or a cut inside a sentence. */
export function placeReview(ref: ReviewRef, review: UsableReview | undefined): PlacedReview | null {
  if (!review || review.id !== ref.id) return null;
  const { id, productId, rating, title, name } = review, body = review.body ?? "";
  const shown = { id, productId, rating, title, name };
  if (ref.start === undefined || ref.end === undefined) return { ...shown, text: body, before: false, after: false };
  if (ref.mark !== textMark(body)) return null;
  const sentences = splitSentences(body);
  const from = sentences.findIndex((s) => s.start === ref.start), to = sentences.findIndex((s) => s.end === ref.end);
  if (from < 0 || to < from) return null;
  return { ...shown, text: body.slice(ref.start, ref.end), before: from > 0, after: to < sentences.length - 1 };
}
/** The words with the cuts marked. */
export const reviewText = (review: Pick<PlacedReview, "text" | "before" | "after">) =>
  `${review.before ? `${CUT} ` : ""}${review.text}${review.after ? ` ${CUT}` : ""}`;

export type PlacedReviews = Record<string, PlacedReview>;
export function placeReviews(refs: ReviewRef[], usable: UsableReview[]): PlacedReviews {
  const byId = new Map(usable.map((review) => [review.id, review]));
  return Object.fromEntries(refs.flatMap((ref) => { const placed = placeReview(ref, byId.get(ref.id)); return placed ? [[refKey(ref), placed]] : []; }));
}
/** The full review on its product's page. */
export function fullReviewHref(productHref: string, id: string) {
  const [path, query = ""] = productHref.split("#")[0].split("?");
  return `${path}?${query ? `${query}&` : ""}review=${id}#review-${id}`;
}
/** Every review a storefront's visible blocks use. */
export const blockRefs = (sections: { enabled: boolean; review?: ReviewRef | null; items?: { review?: ReviewRef | null }[] }[]): ReviewRef[] =>
  sections.filter((section) => section.enabled).flatMap((section) => [section.review, ...(section.items ?? []).map((item) => item.review)])
    .filter((ref): ref is ReviewRef => !!ref);
