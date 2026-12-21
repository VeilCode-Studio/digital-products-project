// Shapes and wording shared by the Customers pages and their server code.
import type { WorkspaceBilling } from "./billing-plans";

export const CUSTOMER_STATES = {
  paying: "Paying",
  trial: "On trial",
  expired: "Lapsed",
  "past-due": "Payment due",
  unverified: "Unverified",
  "no-store": "No store yet",
  suspended: "Suspended",
} as const;
export type CustomerState = keyof typeof CUSTOMER_STATES;

export function customerState(input: { suspended: boolean; verified: boolean; hasStore: boolean; billing: WorkspaceBilling | null; trialEnd: string | null }, now = Date.now()): CustomerState {
  const { billing } = input;
  if (input.suspended) return "suspended";
  if (!input.verified) return "unverified";
  if (!input.hasStore) return "no-store";
  if (billing?.status === "active" || (billing?.status === "trialing" && billing.subscription_id)) return "paying";
  if (billing?.status === "past_due" || billing?.status === "unpaid" || billing?.risk_hold) return "past-due";
  if ((!billing || billing.status === "none") && Date.parse(input.trialEnd ?? "") > now) return "trial";
  return "expired";
}

export type Customer = {
  id: string;
  storeId: string | null;
  email: string;
  storeName: string;
  method: "email" | "google";
  verified: boolean;
  createdAt: string;
  lastSignInAt: string | null;
  state: CustomerState;
  plan: "launch" | "grow" | null;
  interval: "month" | "year" | null;
  trialEnd: string | null;
  setupDone: boolean;
  partner: boolean;
  products: number;
  published: number;
  orders: number;
  revenue: Record<string, number>;
  lastOrderAt: string | null;
  storefronts: number;
  domains: number;
  subscribers: number;
};

export type CustomerDetail = Customer & {
  suspendedReason: string | null;
  subscription: { status: string; cancelling: boolean; url: string } | null;
  payments: { status: string; livemode: boolean }[];
  apps: string[];
  recentProducts: { id: string; name: string; status: string; price_amount: number | null; currency: string | null; created_at: string }[];
  recentOrders: { id: string; amount_total: number; refunded_amount: number | null; currency: string; kind: string | null; fulfillment_status: string | null; created_at: string }[];
  domainList: { hostname: string; status: string }[];
  history: { id: number; action: string; detail: string; created_at: string }[];
};

export const shortDate = (value: string | null) =>
  value ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(value)) : "Never";

export const money = (amount: number, currency: string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(amount / 100);

export const revenueText = (revenue: Record<string, number>) =>
  Object.entries(revenue).map(([currency, amount]) => money(amount, currency)).join(" + ") || "None";
