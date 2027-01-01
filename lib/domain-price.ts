import type { DomainQuote } from "./domain-types";

// What a merchant pays for a domain: Vercel's price, the card fee and about $2 for PodStore, rounded up to end in .99.
// Approved by the platform owner on 1 January 2027. Don't change these numbers without asking.
const KEEP = 200;
/** Stripe's usual fee on a card from outside the UK, with currency conversion: 5.25% and 20p. */
const CARD_PERCENT = 0.0525, CARD_FIXED = 27;

/** In dollars, like the registrar's prices. `cost` is Vercel's price for the whole term. */
export function sellingPrice(cost: number) {
  const least = (Math.round(cost * 100) + KEEP + CARD_FIXED) / (1 - CARD_PERCENT);
  return (Math.ceil((least + 1) / 100) * 100 - 1) / 100;
}
/** A registrar quote as the merchant sees it. */
export const customerQuote = (quote: DomainQuote): DomainQuote => ({
  ...quote,
  ...(quote.price === undefined ? {} : { price: sellingPrice(quote.price) }),
  ...(quote.renewalPrice === undefined ? {} : { renewalPrice: sellingPrice(quote.renewalPrice) }),
});
