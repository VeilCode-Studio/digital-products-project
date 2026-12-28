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

/** Stands for the store's real free-shipping amount in a pop-up's words, filled in when a shopper sees it. */
export const FREE_SHIPPING_TOKEN = "{free_shipping}";
/** "US orders of $50 or more", from what checkout really does. Null when the store has no free delivery to name. */
export function freeShippingWords(goal: FreeShipping | null | undefined, usFree: boolean, abroad: boolean) {
  const orders = abroad ? "US orders" : "orders";
  if (usFree) return abroad ? "every US order" : "every order";
  if (!goal) return null;
  const amount = goal.threshold / 100;
  return `${orders} of ${new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: amount % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(amount)} or more`;
}

/** What is left to spend for free shipping, or 0 once it's reached. */
export function leftForFreeShipping(subtotal: number, goal: FreeShipping) {
  return Math.max(goal.threshold - subtotal, 0);
}
