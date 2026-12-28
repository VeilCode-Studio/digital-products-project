import { cardFee } from "./research.types";
import type { ShipCountry, ShippingSettings } from "./shipping-countries";

// What one sale leaves, everywhere it is shown: the Margins page, the Printful builder, the CJ panel and
// assistants. Safe to import from the browser. Amounts are in minor units.
//
// The supplier's delivery charge only costs the store something when the buyer doesn't cover it, so the sum
// depends on who pays: the buyer (live supplier price), the store (free delivery) or the store's own US rate.

export type PaidBy = "buyer" | "store" | "own-rate" | "off";
export type DeliveryTerms = { paidBy: PaidBy; ownRate: number | null };

/** Who pays delivery to a country under a workspace's settings. `free`: this order has earned free US delivery. */
export function whoPays(settings: ShippingSettings, country: ShipCountry, free = false): PaidBy {
  if (country === "US") return free || settings.usFree ? "store" : settings.usLive ? "buyer" : "own-rate";
  const abroad = settings.countries[country];
  return !abroad ? "off" : abroad.free ? "store" : "buyer";
}

/** What the buyer pays for delivery. A country that's off counts as it would when first switched on: buyer pays. */
export function deliveryCharged({ paidBy, ownRate }: DeliveryTerms, supplierShipping: number | null | undefined) {
  return paidBy === "store" ? 0 : paidBy === "own-rate" ? ownRate ?? 0 : supplierShipping ?? 0;
}

/**
 * Profit on one unit, and that profit as a share of the product's price: price and delivery charged, minus
 * supplier cost, supplier shipping and card fees (which apply to delivery too). While the supplier's shipping
 * is unknown, what the buyer pays for delivery isn't counted as income either.
 */
export function unitMargin(price: number, unitCost: number | null | undefined, supplierShipping: number | null | undefined, charged = 0) {
  if (unitCost === null || unitCost === undefined || price <= 0) return { profit: null, margin: null };
  const known = supplierShipping !== null && supplierShipping !== undefined;
  const delivery = known ? charged : 0;
  const profit = price + delivery - unitCost - (supplierShipping ?? 0) - cardFee(price + delivery);
  return { profit, margin: profit / price };
}

/** The margin under the store's delivery settings, beside the one it would be if the other side paid. */
export function marginBothWays(price: number, unitCost: number | null | undefined, supplierShipping: number | null | undefined, terms: DeliveryTerms) {
  const now = unitMargin(price, unitCost, supplierShipping, deliveryCharged(terms, supplierShipping));
  if (now.margin === null || !supplierShipping) return { now, other: null, otherPays: null };
  const otherPays = terms.paidBy === "store" ? "buyer" as const : "store" as const;
  return { now, other: unitMargin(price, unitCost, supplierShipping, otherPays === "buyer" ? supplierShipping : 0), otherPays };
}
