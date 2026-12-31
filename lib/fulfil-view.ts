import { arrivalDays, businessDays, type DayRange } from "./delivery-days";
import { GIFT_CARD_PAYMENT } from "./code-scope";
import { isOverdue, promisedShipBy } from "./order-dates";
import type { FulfillmentStatus, Order } from "./database.types";

// What the Fulfilment pages show about an order: the queue's rows (app/admin/(workspace)/fulfillment) and the
// order's own page (components/fulfil-order.tsx). Pure, so both read an order the same way.

export const STATUS_LABELS: Record<FulfillmentStatus, string> = {
  needs_ordering: "Awaiting fulfilment", ordered: "Ordered", shipped: "Shipped", delivered: "Delivered", cancelled: "Cancelled",
};

const dayFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
export const dayLabel = (value: string) => dayFormat.format(new Date(value.length === 10 ? `${value}T12:00:00Z` : value));
export const dateLabel = (value: string) => `${dateFormat.format(new Date(value))} UTC`;
export const orderRef = (order: Pick<Order, "stripe_session_id">) => order.stripe_session_id.slice(-8).toUpperCase();
/** "USD 13.00": the currency is spelled out, since what the customer paid and what CJ charges can differ. */
export const cash = (minor: number, currency = "usd") => `${currency.toUpperCase()} ${(minor / 100).toFixed(2)}`;

/** When it has to ship, and how urgent that is. Null once it has shipped or been cancelled. */
export function shipByLabel(order: Order, now = new Date()) {
  const status = order.fulfillment_status ?? "needs_ordering";
  if (status !== "needs_ordering" && status !== "ordered") return null;
  const due = promisedShipBy(order);
  if (isOverdue(order, now)) return { text: `Overdue · was due ${dayLabel(due)}`, tone: "danger" as const };
  const waiting = Math.floor((now.getTime() - Date.parse(order.created_at)) / 86_400_000);
  return { text: `Ship by ${dayLabel(due)}`, tone: status === "needs_ordering" && waiting >= 2 ? "warning" as const : "pending" as const };
}

export type FulfilDelivery = { name: string; amount: number; transit: DayRange | null; processing: DayRange; arrives: DayRange | null };

/** What the customer was told at checkout: the store's days to prepare it, then the delivery's days on the way. */
export function deliveryPromise(order: Pick<Order, "physical_snapshot">): FulfilDelivery | null {
  const shipping = order.physical_snapshot?.shipping, processing = order.physical_snapshot?.processingDays ?? { min: 0, max: 0 };
  if (!shipping) return null;
  return {
    name: shipping.name, amount: shipping.amount, processing, arrives: arrivalDays(shipping, processing),
    transit: shipping.maxDays && shipping.minDays !== null ? { min: shipping.minDays, max: shipping.maxDays } : null,
  };
}

/** Says so when a shipping method would arrive after the date the customer was given. */
export function lateMethod(method: { name: string; maxDays: number | null } | null, delivery: FulfilDelivery | null) {
  if (!method?.maxDays || !delivery?.arrives) return null;
  const latest = delivery.processing.max + method.maxDays;
  return latest > delivery.arrives.max
    ? `${method.name} could take ${latest} business days in all. The customer was told ${businessDays(delivery.arrives)}. Pick a faster method, or send a delay notice.`
    : null;
}

/** What the customer paid, from the order's own figures. A gift card is part of the payment, not money off. */
export function paymentBreakdown(order: Order) {
  if (order.amount_total === null) return null;
  const shipping = order.physical_snapshot?.shipping?.amount ?? 0, tax = order.tax_amount ?? 0, off = order.discount_amount ?? 0;
  const giftCard = order.discount_code === GIFT_CARD_PAYMENT ? off : 0, discount = off - giftCard;
  return { goods: order.amount_total - shipping - tax + off, shipping, tax, discount, giftCard, code: giftCard ? null : order.discount_code ?? null, total: order.amount_total, refunded: order.refunded_amount ?? null, supplier: order.supplier_cost ?? null };
}

export function addressView(order: Pick<Order, "shipping_address">) {
  const a = order.shipping_address;
  const fields = ([
    ["Name", a?.name], ["Phone", a?.phone], ["Address line 1", a?.line1], ["Address line 2", a?.line2],
    ["City", a?.city], ["State", a?.state], ["ZIP code", a?.postal_code], ["Country", a?.country],
  ] as [string, string | null | undefined][]).filter((entry): entry is [string, string] => !!entry[1]);
  return { fields, full: fields.filter(([label]) => label !== "Phone").map(([, value]) => value).join("\n"), place: [a?.city, a?.state, a?.country].filter(Boolean).join(", ") };
}
