// How long an order takes to arrive: the store's processing time plus the delivery's own transit time, in
// business days. Transit is only ever a real figure, from the supplier or the store's own rate. Without one
// there is no estimate, and nothing is shown. Safe to import from the browser.

export type DayRange = { min: number; max: number };
/** Transit days; null, or 0 in a saved order, means nobody gave a figure. */
export type Transit = { minDays: number | null; maxDays: number | null };

export function arrivalDays(transit: Transit | null | undefined, processing: DayRange | null | undefined): DayRange | null {
  if (!transit?.maxDays || transit.minDays === null || !processing) return null;
  const min = Math.max(1, processing.min + transit.minDays);
  return { min, max: Math.max(min, processing.max + transit.maxDays) };
}

/** "5–10 business days", "1 business day". */
export const businessDays = ({ min, max }: DayRange) => `${min === max ? min : `${min}–${max}`} business day${max === 1 ? "" : "s"}`;

/** Stripe Checkout's delivery estimate for a shipping option, left out when there is no real figure. */
export function checkoutEstimate(transit: Transit, processing: DayRange | null | undefined) {
  const days = arrivalDays(transit, processing ?? { min: 0, max: 0 });
  return days
    ? { delivery_estimate: { minimum: { unit: "business_day" as const, value: days.min }, maximum: { unit: "business_day" as const, value: days.max } } }
    : {};
}
