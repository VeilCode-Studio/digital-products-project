import type { DomainPurchase } from "./domain-purchase.types";

// What a merchant reads about a domain purchase, in one place: the Domains page, the result after checkout and the
// email all say the same thing. The registrar's own words are for the platform owner and never shown here.

export const DOMAIN_SALES_CLOSED = "Buying domains is unavailable right now. You can still connect a domain you own";

/** Refusals about PodStore's own registrar or payment account. They'd fail for every merchant, so they stop sales. */
const ACCOUNT = new Set(["forbidden", "not_authorized_for_scope", "unauthorized", "registrar_401", "registrar_402", "registrar_403",
  "registrar_not_configured", "project_key", "wrong_team", "key_expired", "stripe_permission", "buying_paused", "payment_required", "payment_method_required"]);
export const isAccountRefusal = (code: string | null) => !!code && ACCOUNT.has(code);
const TAKEN = new Set(["domain_not_available", "domain_already_registered"]);

type Failed = Pick<DomainPurchase, "status" | "failure_code">;
export function failureReason({ status, failure_code: code }: Failed): string | null {
  if (status === "registration_unknown") return "The registrar hasn't confirmed this registration yet. We're checking it, so please don't buy the domain again.";
  if (!code) return null;
  if (code === "payment_failed") return "Payment failed. No domain registration was attempted.";
  if (isAccountRefusal(code)) return "The registrar refused the order because of a problem with PodStore's account. It wasn't your card or your details.";
  if (TAKEN.has(code)) return "Someone else registered this domain before we could.";
  if (code === "expected_price_mismatch" || code === "registration_quote_changed") return "The price changed before the domain could be registered.";
  if (/contact/.test(code)) return "The registrar didn't accept the contact details.";
  if (/timeout|no_answer|confirmation_pending/.test(code)) return "The registrar didn't answer in time and the domain wasn't registered.";
  return "The registrar couldn't register this domain.";
}

type Money = Pick<DomainPurchase, "status" | "amount" | "capture_method" | "payment_captured_at" | "refund_kind" | "refund_reference" | "payment_error">;
export const domainMoney = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

/** Where the merchant's money is after a failed purchase: a short label and what to expect on their statement. */
export function moneyBack(row: Money): { label: string; detail: string; reference: string | null } | null {
  const amount = domainMoney(row.amount), held = row.capture_method === "manual" && !row.payment_captured_at;
  if (row.status === "refund_failed") return { label: "Refund needs review", detail: `Returning your ${amount} didn't go through. We've been alerted and are looking into it. You don't need to do anything.`, reference: null };
  if (row.status === "registration_failed" || row.status === "refund_pending")
    return held ? { label: "Releasing the hold", detail: `Your card wasn't charged. We're releasing the ${amount} hold on it.`, reference: null }
      : { label: "Refund on its way", detail: `Your ${amount} is being returned.`, reference: null };
  if (row.status !== "refunded") return null;
  if (row.refund_kind === "released") return { label: "Not charged", detail: `Your card was never charged. The ${amount} hold was released. Your bank may show it as pending for a few days before it disappears.`, reference: null };
  if (row.refund_kind === "reversed") return { label: "Reversed", detail: `The ${amount} charge disappears from your statement. There is no separate credit to look for.`, reference: row.refund_reference };
  if (row.refund_kind === "refunded") return { label: "Refunded", detail: `A ${amount} credit arrives in 5 to 10 business days.`, reference: row.refund_reference };
  return { label: "Refunded", detail: `Your ${amount} was returned. Either the charge disappears from your statement, or a credit arrives in 5 to 10 business days.`, reference: row.refund_reference };
}

/** A failed purchase as the Domains page lists it. */
export type DomainPurchaseRecord = {
  id: string; domain: string; amount: number; date: string; sandbox: boolean;
  label: string; reason: string | null; detail: string | null; reference: string | null;
  tone: "failed" | "waiting"; retry: boolean;
};
const WAITING: Partial<Record<DomainPurchase["status"], string>> = { paid: "Waiting to register", registering: "Registering", registration_pending: "Registering", registration_unknown: "Being checked" };

/** `open`: whether domains are on sale again, which is when trying again can work. */
export function purchaseRecord(row: DomainPurchase, open: boolean): DomainPurchaseRecord {
  const money = moneyBack(row), waiting = WAITING[row.status];
  return {
    id: row.id, domain: row.hostname, amount: row.amount, date: row.created_at, sandbox: !row.livemode,
    label: money?.label ?? waiting ?? "Registration failed", reason: failureReason(row),
    detail: money?.detail ?? (waiting ? row.capture_method === "manual" && !row.payment_captured_at ? "Your card is charged only once the domain is registered." : "Your payment was received." : null),
    reference: money?.reference ?? null, tone: money ? "failed" : "waiting",
    retry: open && row.status === "refunded" && !TAKEN.has(row.failure_code ?? ""),
  };
}
