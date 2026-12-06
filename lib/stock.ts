// Stock counts per variant (product_variants.stock). Null means the owner doesn't count it: it never
// sells out. Paid orders count it down in the database (the orders_take_stock trigger); checkout refuses
// more than is left, and shoppers see "Sold out" at 0 and "Only 3 left" when it runs low.

type Counted = { stock?: number | null };

/** At or below this many, shoppers see how many are left. */
export const LOW_STOCK = 5;

const counted = (variant: Counted) => typeof variant.stock === "number" && Number.isFinite(variant.stock);

export function soldOut(variant: Counted) {
  return counted(variant) && variant.stock! <= 0;
}

/** How many are left when it's running low, for "Only 3 left"; null otherwise. */
export function lowStock(variant: Counted) {
  return counted(variant) && variant.stock! > 0 && variant.stock! <= LOW_STOCK ? variant.stock! : null;
}

/** Why `quantity` can't be bought, or null when it can. */
export function stockProblem(variant: Counted, quantity: number, label: string) {
  if (!counted(variant)) return null;
  if (variant.stock! <= 0) return `${label} is sold out.`;
  return quantity > variant.stock! ? `Only ${variant.stock} of ${label} left. Choose ${variant.stock} or fewer.` : null;
}
