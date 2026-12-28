// What the merchant sees before approving an assistant's change to a live product. Browser-safe.
export type SuggestionLine = {
  id: string; label: string; isNew: boolean;
  /** Cents. `was` only when the price changes. */
  price: number; was: number | null;
  /** From the supplier when suggested; null when it wasn't looked up. */
  cost: number | null; keep: number | null; margin: number | null;
  changes: string[];
};
export type SuggestionReview = {
  id: string; productId: string; productName: string; assistant: string | null; note: string; createdAt: string;
  /** The product was saved after this was suggested, so it can't be approved. */
  outOfDate: boolean;
  lines: SuggestionLine[]; removed: string[]; other: string[];
  /** What Google would be told, in plain words; empty when that doesn't change. */
  google: string[];
  /** Nothing else changes, so shoppers see no difference. */
  googleOnly: boolean;
  document: Record<string, unknown>;
};
/** A suggestion already approved or declined. `by` is the assistant that did it; null when it was the merchant. */
export type SuggestionDecision = { id: string; productId: string; productName: string; approved: boolean; by: string | null; at: string };
