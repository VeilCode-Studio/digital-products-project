import type Stripe from "stripe";

/**
 * Whether Stripe says a checkout is finished with nothing left to collect, so its order can be made.
 *
 * A code or gift card can bring the total to zero. Stripe then takes no payment: there is no PaymentIntent, and
 * the session is free only when it is both complete and worth exactly zero. Anything pending or unpaid is not.
 */
export function checkoutSettled(session: Pick<Stripe.Checkout.Session, "status" | "payment_status" | "amount_total">) {
  if (session.payment_status === "unpaid") return false;
  if (session.amount_total === 0) return session.status === "complete";
  return session.payment_status === "paid";
}
