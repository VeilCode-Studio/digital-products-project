// The Free-shipping goal app (lib/apps.ts): "Free shipping on orders over $X". A storefront keeps it in
// its site (StoreSite.freeShipping), a single-product store on its page (StorePage.freeShipping). The bag
// and buy box show how close the shopper is; checkout makes delivery free once the goods reach it.

export type FreeShipping = { threshold: number };

/** In minor units: from $1 to $10,000. */
export const FREE_SHIPPING_MIN = 100;
export const FREE_SHIPPING_MAX = 1_000_000;

export class FreeShippingError extends Error {}

/** A stored or submitted goal; undefined when there is none. */
export function parseFreeShipping(value: unknown): FreeShipping | undefined {
  if (value === undefined || value === null) return undefined;
  const threshold = typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>).threshold : undefined;
  if (typeof threshold !== "number" || !Number.isInteger(threshold) || threshold < FREE_SHIPPING_MIN || threshold > FREE_SHIPPING_MAX)
    throw new FreeShippingError("Set free shipping from $1 to $10,000.");
  return { threshold };
}

/** Whether goods worth `subtotal` (after bundle prices, before discount codes) ship free. */
export function shipsFree(subtotal: number, goal: FreeShipping | null | undefined) {
  return !!goal && subtotal >= goal.threshold;
}

/** What is left to spend for free shipping, or 0 once it's reached. */
export function leftForFreeShipping(subtotal: number, goal: FreeShipping) {
  return Math.max(goal.threshold - subtotal, 0);
}
