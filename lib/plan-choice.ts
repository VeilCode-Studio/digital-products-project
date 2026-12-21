// The plan someone picked on the pricing page, carried through signup so Billing can preselect it.
// It only ever preselects: nothing is charged until the owner confirms in Stripe.
import type { BillingInterval, PaidPlan } from "./billing-plans";

export type PlanChoice = { plan: PaidPlan; interval: BillingInterval };

export function parsePlanChoice(plan: unknown, interval: unknown): PlanChoice | null {
  if (plan !== "launch" && plan !== "grow") return null;
  return { plan, interval: interval === "year" ? "year" : "month" };
}

export const planChoiceQuery = (choice: PlanChoice) => `?plan=${choice.plan}&interval=${choice.interval}`;
