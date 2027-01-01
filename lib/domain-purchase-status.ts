import "server-only";
import { getStripe } from "./stripe";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { ownedDomainPurchase, recordDomainPayment, securedPayment, type DomainPurchaseContext } from "./domain-purchase-journal";
import { advanceDomainPurchase, updateDomainPurchase } from "./domain-purchase-fulfillment";
import { domainSales } from "./domain-sales";
import { failureReason, moneyBack, purchaseRecord, type DomainPurchaseRecord } from "./domain-purchase-text";
import type { DomainPurchase } from "./domain-purchase.types";

/** held: approved but not charged. unpaid: the domain is theirs but the charge didn't go through. */
const paidState = (row: DomainPurchase) => row.capture_method !== "manual" || row.payment_captured_at ? "paid" : ["registration_failed", "refund_pending", "refunded"].includes(row.status) ? "released" : row.payment_error && row.status === "registered" ? "unpaid" : "held";

/** Purchases that failed or are still under way, newest first. Registered domains are in the list of domains instead. */
export async function domainPurchaseHistory(context: DomainPurchaseContext): Promise<DomainPurchaseRecord[]> {
  const { data, error } = await getSupabase().from("domain_purchases").select("*").eq("store_id", context.storeId).eq("owner_user_id", context.ownerId)
    .eq("origin", context.origin).eq("livemode", context.livemode)
    .in("status", ["paid", "registering", "registration_pending", "registration_unknown", "registration_failed", "refund_pending", "refund_failed", "refunded"])
    .order("created_at", { ascending: false }).limit(20);
  if (error) throw new HttpError(503, "Your domain purchases could not be loaded.");
  if (!data.length) return [];
  const [{ open }, done] = await Promise.all([domainSales(), getSupabase().from("domain_purchases").select("hostname").eq("store_id", context.storeId).eq("livemode", context.livemode).eq("status", "registered").in("hostname", data.map((row) => row.hostname))]);
  // One that has been bought since, or is being bought again right now, has nothing left to try.
  const settled = new Set([...(done.data ?? []), ...data.filter((row) => row.status !== "refunded")].map((row) => row.hostname));
  return data.map((row, i) => purchaseRecord(row, open && !settled.has(row.hostname) && data.findIndex((r) => r.hostname === row.hostname) === i));
}

export async function domainPurchaseStatus(id: string, context: DomainPurchaseContext, reconcile = false) {
  let row = await ownedDomainPurchase(id, context);
  if (!row) throw new HttpError(404, "Domain purchase not found.");
  let paymentStatus = row.status === "checkout_pending" ? "pending" : row.status === "expired" ? row.failure_code === "payment_failed" ? "failed" : "expired" : paidState(row);
  let checkoutUrl: string | null = null;
  if (row.status === "checkout_pending" && row.stripe_session_id) {
    const session = await getStripe().checkout.sessions.retrieve(row.stripe_session_id, { expand: ["payment_intent"] }, { timeout: 12000, maxNetworkRetries: 0 }).catch(() => null);
    if (!session) throw new HttpError(503, "Stripe could not confirm the latest payment status. Please check again.");
    const intent = session.payment_intent && typeof session.payment_intent !== "string" ? session.payment_intent : null;
    const secured = await securedPayment(row, session).catch(() => null);
    paymentStatus = secured ? row.capture_method === "manual" ? "held" : "paid" : session.status === "expired" ? "expired"
      : intent?.status === "processing" ? "processing" : intent?.last_payment_error ? "failed" : session.status === "complete" ? "processing" : "pending";
    checkoutUrl = session.status === "open" ? session.url : null;
    if (reconcile && secured) {
      await recordDomainPayment(row, session);
      row = (await ownedDomainPurchase(id, context))!;
    } else if (reconcile && paymentStatus === "expired") row = await updateDomainPurchase(row, { status: "expired", contact: null });
  }
  if (reconcile && row.status !== "checkout_pending" && row.status !== "expired") { row = await advanceDomainPurchase(row); paymentStatus = paidState(row); }
  const { data: connection } = await getSupabase().from("store_domains").select("status,hostname").eq("store_id", context.storeId).eq(row.storefront_id ? "storefront_id" : "product_id", row.storefront_id ?? row.product_id ?? "").eq("hostname", row.hostname).maybeSingle();
  return { id: row.id, domain: row.hostname, amount: row.amount, years: row.years, autoRenew: row.auto_renew,
    sandbox: !row.livemode, status: row.status, paymentStatus, checkoutUrl,
    connectionStatus: !row.livemode ? "simulation" : connection?.hostname === row.hostname ? connection.status : "not_connected",
    failure: row.status === "registered" ? null : failureReason(row), money: moneyBack(row),
  };
}
export type DomainPurchaseSummary = Awaited<ReturnType<typeof domainPurchaseStatus>>;
