import "server-only";
import { getEnv } from "./env";
import { getSupabase } from "./supabase";
import { advanceDomainPurchase, refreshRefund, settleFailedRefund, tellMerchant, updateDomainPurchase } from "./domain-purchase-fulfillment";
import { getStripe } from "./stripe";
import { recordDomainPayment, securedPayment } from "./domain-purchase-journal";
import { domainPurchaseMode } from "./domain-purchase-mode";
import { domainSales } from "./domain-sales";
import { cleanProviderMessage, logDomainFailure } from "./domain-failure-log";
import { forgetIntegrationHealth, reportIntegrationFailure, reportIntegrationOk } from "./integration-health";
import type { DomainPurchase } from "./domain-purchase.types";

const DAY = 86_400_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

async function recover(row: DomainPurchase) {
  if (row.status === "checkout_pending") {
    if (row.stripe_session_id) {
      const session = await getStripe().checkout.sessions.retrieve(row.stripe_session_id, {}, { timeout: 12000, maxNetworkRetries: 0 });
      if (await securedPayment(row, session)) return recordDomainPayment(row, session);
      if (session.status === "expired") return updateDomainPurchase(row, { status: "expired", contact: null });
    }
    // Isolate payment recovery from registration so an external outage cannot exhaust the worker budget.
    return updateDomainPurchase(row, {});
  }
  if (row.status === "refund_failed") return settleFailedRefund(row);
  if (row.status === "refunded") return tellMerchant(await refreshRefund(row));
  const result = await advanceDomainPurchase(row);
  // Move it to the back of the line, so one stuck order never holds up the rest.
  if (result.updated_at === row.updated_at) await updateDomainPurchase(result, {});
}

/** Every five minutes: finishes orders whose browser or Stripe notice never came back, and keeps the sales state true. */
export async function recoverDomainPurchases(limit = 2) {
  if (!domainPurchaseMode()) return { checked: 0 };
  const origin = new URL(getEnv().APP_URL).origin;
  const livemode = /^(sk|rk)_live_/.test(getEnv().STRIPE_SECRET_KEY);
  const mine = () => getSupabase().from("domain_purchases").select("*").eq("origin", origin).eq("livemode", livemode);
  const [active, uncharged, refused, returned] = await Promise.all([
    mine().in("status", ["checkout_pending","paid","registering","registration_pending","registration_unknown","registration_failed","refund_pending"]).lt("updated_at", ago(2 * 60_000)).order("updated_at").limit(limit),
    mine().eq("status", "registered").eq("capture_method", "manual").is("payment_captured_at", null).lt("updated_at", ago(10 * 60_000)).order("updated_at").limit(1),
    mine().eq("status", "refund_failed").lt("updated_at", ago(3600_000)).order("updated_at").limit(1),
    // The email, the kind of refund, then the bank's reference, which can take a week.
    mine().eq("status", "refunded").gt("created_at", ago(15 * DAY)).lt("updated_at", ago(4 * 60_000)).order("updated_at").limit(20),
  ]);
  if (active.error || uncharged.error || refused.error || returned.error) throw new Error("Domain purchase recovery lookup failed");
  const followUp = (returned.data ?? []).filter((row) => !row.failure_emailed_at || (!!row.stripe_refund_id && (!row.refund_kind || (!row.refund_reference && row.refund_kind === "refunded" && row.updated_at < ago(DAY / 4))))).slice(0, 1);
  const rows = [...(active.data ?? []), ...(uncharged.data ?? []), ...(refused.data ?? []), ...followUp];
  await Promise.all(rows.map((row) => recover(row).catch((error: unknown) => logDomainFailure("webhook", row, "recovery_failed", cleanProviderMessage(error instanceof Error ? error.message : null, row.contact)))));
  if (livemode) { await domainSales(); await reportStuck(mine); }
  return { checked: rows.length };
}

const STUCK: [test: (row: DomainPurchase) => boolean, text: string][] = [
  [(row) => row.status === "refund_failed", "the refund failed. Refund it in Stripe"],
  [(row) => row.status === "registered", "the order went through but the card couldn't be charged. Ask the merchant to pay"],
  [(row) => row.status === "refund_pending", "the money still hasn't been returned"],
  [(row) => row.status === "registration_unknown", "Vercel hasn't confirmed the order. Look for it in Vercel → Domains"],
];
/** Orders only a person can finish: one alert to the platform owner, naming the domain and never the buyer. */
async function reportStuck(mine: () => ReturnType<ReturnType<ReturnType<typeof getSupabase>["from"]>["select"]>) {
  const [failed, uncharged, slow] = await Promise.all([
    mine().eq("status", "refund_failed").limit(5),
    mine().eq("status", "registered").eq("capture_method", "manual").is("payment_captured_at", null).not("payment_error", "is", null).limit(5),
    mine().in("status", ["refund_pending", "registration_unknown"]).lt("submitted_at", ago(2 * 3600_000)).limit(5),
  ]);
  const rows = [failed, uncharged, slow].flatMap((r) => (r.data ?? []) as unknown as DomainPurchase[]);
  if (!rows.length) return reportIntegrationOk("domain_orders");
  forgetIntegrationHealth("domain_orders");
  await reportIntegrationFailure("domain_orders", rows.map((row) => `${row.hostname}: ${STUCK.find(([test]) => test(row))![1]}.`).join(" "));
}
