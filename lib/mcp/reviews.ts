import "server-only";
import { HttpError } from "../http";
import { usableReviews } from "../review-marketing";
import { cutTo, parseReviewRef, splitSentences, VERIFIED, type ReviewRef } from "../review-refs";

// Buyers' published reviews for assistants. They can choose a review and which neighbouring sentences to keep;
// the words always come from the review itself, so there is nothing here an assistant could reword.

/** The reviews that may be used, with their sentences numbered. Never an order, an email address or a full name. */
export async function assistantReviews(storeId: string, storefrontId?: string) {
  const reviews = (await usableReviews(storeId)).filter((review) => !storefrontId || review.storefrontId === storefrontId);
  return {
    reviews: reviews.map(({ id, productId, productName, storefrontId, rating, title, body, name, createdAt }) => ({
      id, productId, productName, storefrontId, rating, title, body, name, createdAt, mark: VERIFIED,
      sentences: splitSentences(body ?? "").map((sentence, i) => ({ number: i + 1, text: sentence.text })),
    })),
    howToUse: "Pass {id} as review to a quote block, a testimonials item, a pop-up's content or an email campaign. To shorten, add from_sentence and to_sentence (one unbroken run); the cut is marked and the full review linked. Never retype, reword, translate or paraphrase a review, or change its rating.",
    whyOnlyThese: "Published reviews from verified purchases where the buyer agreed to marketing use. Others stay on their product page.",
    manageUrl: "/admin/reviews",
  };
}

/** An assistant's {id, from_sentence?, to_sentence?} (or a reference read back from a draft) as a checked reference. */
export async function assistantReviewRef(value: unknown, storeId: string): Promise<ReviewRef | null> {
  if (value === null) return null;
  const input = value as { id?: unknown; from_sentence?: unknown; to_sentence?: unknown };
  const ref = parseReviewRef({ ...(value as object) });
  if (!ref) throw new HttpError(400, "Choose a review by its id from list_reviews.");
  const [review] = await usableReviews(storeId, [ref.id]);
  if (!review) throw new HttpError(409, "That review can't be used. Choose one from list_reviews.");
  if (input.from_sentence == null && input.to_sentence == null) return ref;
  const count = splitSentences(review.body ?? "").length, from = Number(input.from_sentence ?? 1), to = Number(input.to_sentence ?? count);
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to > count || from > to) throw new HttpError(400, `Choose neighbouring sentences from 1 to ${count}.`);
  return cutTo(review, from - 1, to - 1);
}

/** The same, for every block of a storefront document an assistant sends. */
export async function assistantSiteReviews(site: unknown, storeId: string): Promise<unknown> {
  if (!site || typeof site !== "object") return site;
  const wanted = (entry: unknown): entry is Record<string, unknown> => !!entry && typeof entry === "object" && !!(entry as { review?: unknown }).review;
  const convert = async (ref: unknown) => {
    const { from_sentence, to_sentence } = ref as Record<string, unknown>;
    // A reference already in the draft goes through as it is: it may point at a review that is hidden for now.
    return from_sentence == null && to_sentence == null ? ref : assistantReviewRef(ref, storeId);
  };
  const blocks = async (sections: unknown) => !Array.isArray(sections) ? sections : Promise.all(sections.map(async (section) => {
    if (!section || typeof section !== "object") return section;
    const items = (section as { items?: unknown }).items;
    return {
      ...section, ...(wanted(section) ? { review: await convert(section.review) } : {}),
      ...(Array.isArray(items) ? { items: await Promise.all(items.map(async (item) => (wanted(item) ? { ...item, title: "", text: "", review: await convert(item.review) } : item))) } : {}),
    };
  }));
  const { sections, pages } = site as { sections?: unknown; pages?: unknown };
  return {
    ...site, ...(sections === undefined ? {} : { sections: await blocks(sections) }),
    ...(Array.isArray(pages) ? { pages: await Promise.all(pages.map(async (page) => (page && typeof page === "object" && Array.isArray(page.sections) ? { ...page, sections: await blocks(page.sections) } : page))) } : {}),
  };
}
