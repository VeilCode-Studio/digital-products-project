export type PaidPlan = "launch" | "grow";
export type BillingInterval = "month" | "year";
export const BILLING_APP = "veilcode-workspace-billing";
export const PLANS = {
  build: {
    name: "Trial workspace",
    month: 0,
    year: 0,
    description:
      "A 14-day trial. A subscription is required to continue afterwards.",
  },
  launch: {
    name: "Launch",
    month: 1900,
    year: 19000,
    description:
      "Everything you need to start selling digital and physical products.",
  },
  grow: {
    name: "Grow",
    month: 3900,
    year: 39000,
    description:
      "Bring your catalog together with branded storefronts and collections.",
  },
} as const;
export type BillingConfig = {
  livemode: boolean;
  enabled: boolean;
  prices: Record<string, string>;
  portal_configuration: string | null;
  grow_portal_configuration: string | null;
  founder_coupon: string | null;
  automatic_tax: boolean;
};
export type WorkspaceBilling = {
  store_id: string;
  livemode: boolean;
  customer_id: string | null;
  subscription_id: string | null;
  plan: "build" | PaidPlan;
  status: string;
  interval: BillingInterval | null;
  trial_used: boolean;
  trial_end: string | null;
  paid_through: string | null;
  cancel_at_period_end: boolean;
  risk_hold: boolean;
  last_observed_at: string;
  created_at: string;
};
export type BillingAttempt = {
  store_id: string;
  livemode: boolean;
  id: string;
  owner_id: string;
  plan: PaidPlan;
  interval: BillingInterval;
  price_id: string;
  coupon_id: string | null;
  trial_days: number;
  stripe_session_id: string | null;
  state: string;
  created_at: string;
};
export function hasSellingAccess(
  row: WorkspaceBilling | null,
  now = Date.now(),
) {
  if (!row || row.risk_hold) return false;
  return (
    (row.status === "trialing" && Date.parse(row.trial_end ?? "") > now) ||
    (row.status === "active" && Date.parse(row.paid_through ?? "") > now)
  );
}
