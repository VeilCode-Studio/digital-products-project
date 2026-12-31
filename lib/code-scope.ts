// What a discount code works on, and what it takes off a bag. Used by the bag's code box, by checkout and by
// the profit check before a sale starts, so all three agree. Pure and client-safe.

export const CODE_SCOPES = ["all", "storefront", "collection", "products"] as const;
/** "all" is every product in every store, and Stripe knows it too. The others only PodStore can check. */
export type CodeScope = (typeof CODE_SCOPES)[number];
export type Offer = { percent_off: number | null; amount_off: number | null; currency: string | null };
export type Scoped = { scope: CodeScope; storefront_id: string | null; collection_id: string | null; product_ids: string[] };

/** Saved as an order's code when a gift card paid for some of it: a payment, not a discount. Can't clash with a real code, which has no spaces. */
export const GIFT_CARD_PAYMENT = "Gift card";

type Collections = { collections: { id: string; name: string; productIds: string[] }[]; productIds: string[] };
type Line = { productId: string; unitAmount: number; quantity: number };

export function offerLabel(offer: Offer) {
  if (offer.percent_off) return `${offer.percent_off}% off`;
  const amount = (offer.amount_off ?? 0) / 100;
  return `${new Intl.NumberFormat("en-US", { style: "currency", currency: (offer.currency ?? "usd").toUpperCase(), minimumFractionDigits: amount % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(amount)} off`;
}

/** The storefront's products a code covers right now. A collection is read live, so what's in it today counts. */
export function coveredProducts(code: Scoped, site: Collections): Set<string> {
  const inStore = new Set(site.productIds);
  if (code.scope === "all" || code.scope === "storefront") return inStore;
  const ids = code.scope === "collection" ? site.collections.find((entry) => entry.id === code.collection_id)?.productIds ?? [] : code.product_ids;
  return new Set(ids.filter((id) => inStore.has(id)));
}

/** What the code takes off these lines, in minor units. A fixed amount is taken once, and never more than the lines cost. */
export function codeDiscount(offer: Offer, covered: Set<string>, lines: Line[], currency: string) {
  const goods = lines.reduce((sum, line) => sum + (covered.has(line.productId) ? line.unitAmount * line.quantity : 0), 0);
  if (offer.percent_off) return Math.round((goods * offer.percent_off) / 100);
  return offer.currency === currency ? Math.min(offer.amount_off ?? 0, goods) : 0;
}
