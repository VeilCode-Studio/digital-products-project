import "server-only";
import type Stripe from "stripe";
import { getSupabase } from "./supabase";
import { getStripe } from "./stripe";
import { getEnv } from "./env";
import { HttpError } from "./http";
import { recordDomainPayment, securedPayment, claimDomainRegistration, ownedDomainPurchase, bindDomainCheckout, DOMAIN_PURCHASE_APP } from "./domain-purchase-journal";
import { submitDomainRegistration, domainRegistrationStatus, ownsRegisteredDomain, RegistrarFailure } from "./domain-registrar";
import { connectDomain, checkDomain, renewalCost, searchDomain } from "./domain-provider";
import { purchaseTarget, registrarCost, type DomainPurchase, type RefundKind } from "./domain-purchase.types";
import { cleanProviderMessage, logDomainFailure } from "./domain-failure-log";
import { noteExpiry, registrarExpiry } from "./domain-expiry";
import { addYears, wasRenewed } from "./domain-renewal-rules";
import { closeDomainSales, domainSales } from "./domain-sales";
import { sendDomainFailureEmail } from "./domain-purchase-email";

const table = () => getSupabase().from("domain_purchases");
export async function updateDomainPurchase(row: DomainPurchase, patch: Partial<DomainPurchase>) {
  const { data, error } = await table().update(patch).eq("id", row.id).eq("status", row.status).select("*").maybeSingle();
  if (error) throw new HttpError(503, "The domain purchase status could not be saved. Please check again.");
  if (data) return data;
  const current = await ownedDomainPurchase(row.id, { ownerId: row.owner_user_id, storeId: row.store_id, origin: row.origin, livemode: row.livemode });
  if (!current) throw new HttpError(404, "Domain purchase not found.");
  return current;
}
const id = (value: string | { id: string } | null) => typeof value === "string" ? value : value?.id;
const once = (key: string) => ({ idempotencyKey: key, maxNetworkRetries: 0, timeout: 12000 });

/** Stripe is still answering the same request from another notice: that one writes down the result. */
const alreadyUnderWay = (error: unknown) => (error as { code?: string } | null)?.code === "idempotency_key_in_use";

/** Charges the held card. The registrar has registered the domain, or the hold is about to end while it still might. */
async function chargeHold(row: DomainPurchase) {
  if (row.capture_method !== "manual" || row.payment_captured_at || !row.stripe_payment_intent_id) return row;
  let state = "";
  try {
    let intent = await getStripe().paymentIntents.retrieve(row.stripe_payment_intent_id, {}, { timeout: 12000, maxNetworkRetries: 1 });
    if (intent.status === "requires_capture") intent = await getStripe().paymentIntents.capture(intent.id, {}, once(`domain-capture-${row.id}`));
    state = intent.status;
    if (intent.status !== "succeeded" || intent.amount_received !== row.amount) throw new Error(`Payment is ${intent.status}`);
    return updateDomainPurchase(row, { payment_captured_at: new Date().toISOString(), payment_error: null });
  } catch (error) {
    if (alreadyUnderWay(error)) return row;
    const code = state === "canceled" ? "hold_ended" : "charge_not_confirmed";
    logDomainFailure("charge", row, code, cleanProviderMessage(error instanceof Error ? error.message : null, row.contact));
    return updateDomainPurchase(row, { payment_error: code });
  }
}

const REFUNDED: Record<string, RefundKind> = { reversal: "reversed", refund: "refunded" };
/** How a refund reaches the card. Stripe can take a while to say, and up to a week to give the bank's reference. */
function refundFacts(refund: Stripe.Refund) {
  const card = refund.destination_details?.card;
  return { refund_kind: REFUNDED[card?.type ?? ""] ?? null, refund_reference: card?.reference_status === "available" ? card.reference?.slice(0, 100) ?? null : null };
}
/** The one refund this purchase may have. Looked up first, so an old order can never be refunded twice. */
async function findRefund(row: DomainPurchase, intentId: string) {
  if (row.stripe_refund_id) return getStripe().refunds.retrieve(row.stripe_refund_id);
  const { data } = await getStripe().refunds.list({ payment_intent: intentId, limit: 20 }, { timeout: 12000, maxNetworkRetries: 1 });
  return data.find((r) => r.status !== "failed" && r.status !== "canceled" && r.amount === row.amount);
}

/** Gives the money back after a failed registration: ends the hold, or refunds a payment that was already taken. */
async function returnPayment(row: DomainPurchase) {
  if (!row.stripe_payment_intent_id) throw new HttpError(409, "The payment reference is missing. Reconciliation is required.");
  if (row.status === "registration_failed") row = await updateDomainPurchase(row, { status: "refund_pending" });
  if (row.status !== "refund_pending") return row;
  const intentId = row.stripe_payment_intent_id;
  if (!intentId) throw new HttpError(409, "The payment reference is missing. Reconciliation is required.");
  try {
    if (row.capture_method === "manual" && !row.payment_captured_at) {
      let intent = await getStripe().paymentIntents.retrieve(intentId, {}, { timeout: 12000, maxNetworkRetries: 1 });
      if (intent.status === "requires_capture") intent = await getStripe().paymentIntents.cancel(intentId, {}, once(`domain-release-${row.id}`));
      if (intent.status === "canceled") return await updateDomainPurchase(row, { status: "refunded", refund_kind: "released", payment_error: null });
      if (intent.status !== "succeeded") throw new Error(`Payment is ${intent.status}`);
      // Charged, but we stopped before writing it down: it needs a refund after all.
      row = await updateDomainPurchase(row, { payment_captured_at: new Date().toISOString() });
      if (row.status !== "refund_pending") return row;
    }
    const refund = await findRefund(row, intentId)
      ?? await getStripe().refunds.create({ payment_intent: intentId, amount: row.amount, metadata: { domain_purchase_id: row.id } }, once(`domain-refund-${row.id}`));
    if (refund.amount !== row.amount || id(refund.payment_intent) !== intentId) throw new Error("Refund mismatch");
    const failed = refund.status === "failed" || refund.status === "canceled";
    if (failed) logDomainFailure("refund", row, `refund_${refund.status}`, refund.failure_reason ?? null);
    return await updateDomainPurchase(row, { stripe_refund_id: refund.id, ...refundFacts(refund), payment_error: failed ? `refund_${refund.status}` : null,
      status: refund.status === "succeeded" ? "refunded" : failed ? "refund_failed" : "refund_pending" });
  } catch (error) {
    if (alreadyUnderWay(error)) return row;
    logDomainFailure("refund", row, "refund_not_confirmed", cleanProviderMessage(error instanceof Error ? error.message : null, row.contact));
    return updateDomainPurchase(row, { payment_error: "refund_not_confirmed" });
  }
}
/** After a refund failed, someone returns the money in Stripe. Noticed here; a new refund is never started. */
export async function settleFailedRefund(row: DomainPurchase) {
  if (row.status !== "refund_failed" || !row.stripe_payment_intent_id) return row;
  const { data } = await getStripe().refunds.list({ payment_intent: row.stripe_payment_intent_id, limit: 20 }, { timeout: 12000, maxNetworkRetries: 1 });
  const refund = data.find((r) => r.status === "succeeded" && r.amount === row.amount);
  if (!refund) return updateDomainPurchase(row, {});
  row = await updateDomainPurchase(row, { status: "refund_pending" });
  return tellMerchant(await updateDomainPurchase(row, { status: "refunded", ...refundFacts(refund), payment_error: null }));
}
/** The refund's type and bank reference arrive after the refund itself. */
export async function refreshRefund(row: DomainPurchase) {
  if (row.status !== "refunded" || !row.stripe_refund_id) return row;
  const facts = refundFacts(await getStripe().refunds.retrieve(row.stripe_refund_id));
  return updateDomainPurchase(row, { refund_kind: facts.refund_kind ?? row.refund_kind, refund_reference: facts.refund_reference ?? row.refund_reference });
}
async function connectRegisteredDomain(row: DomainPurchase) {
  // Sandbox registration never writes real DNS/project assignments.
  if (!row.livemode || row.kind === "renewal") return;
  const { data, error } = await getSupabase().from("store_domains").select("*").eq("store_id", row.store_id).eq(row.storefront_id ? "storefront_id" : "product_id", row.storefront_id ?? row.product_id ?? "").eq("role", "primary").maybeSingle();
  if (error) return;
  try {
    if (!data) await connectDomain(purchaseTarget(row), row.hostname, row.store_id);
    else if (data.hostname === row.hostname && data.status !== "active") await checkDomain(data.id, row.store_id);
  } catch (error) {
    // Registration remains completed. Connection is a separate retryable operation.
    console.error("Bought domain not connected yet", row.id, error instanceof Error ? error.message.slice(0, 160) : "");
  }
}
async function registrationFailed(row: DomainPurchase, code: string, message: string | null = null) {
  logDomainFailure("registration", row, code, message);
  return updateDomainPurchase(row, { status: "registration_failed", failure_code: code, failure_message: message });
}
const registered = (row: DomainPurchase, now = new Date().toISOString()) => updateDomainPurchase(row, { status: "registered", registered_at: now, ...(row.kind === "renewal" ? {} : { expires_at: addYears(now, row.years) }), contact: null, failure_code: null, failure_message: null });

const HOUR = 3600_000;
const since = (row: DomainPurchase) => Date.now() - Date.parse(row.submitted_at ?? row.updated_at);
/** The registrar never answered. The order is never sent again: we look for the domain, and give up once it clearly isn't ours. */
async function settleUnanswered(row: DomainPurchase) {
  const age = since(row);
  if (!row.livemode) return age > 60_000 ? registrationFailed(row, row.failure_code ?? "registrar_no_answer") : row;
  const ours = await ownsRegisteredDomain(row).catch(() => null);
  if (ours) return registered(row);
  if (ours === null || age < HOUR) return row;
  // Whether a renewal went through only shows in the expiry date, so it gets the full day to appear.
  if (row.kind === "renewal") return age > 24 * HOUR ? registrationFailed(row, row.failure_code ?? "registrar_no_answer", row.failure_message) : row;
  const [quote] = await searchDomain(row.hostname).catch(() => []);
  return quote?.available === true || age > 24 * HOUR ? registrationFailed(row, row.failure_code ?? "registrar_no_answer", row.failure_message) : row;
}

/** The same for a renewal: still needed, and still at the price that was agreed. */
async function readyToRenew(row: DomainPurchase) {
  const [sales, cost, now] = await Promise.all([domainSales({ fresh: true }), row.livemode ? renewalCost(row.hostname) : null, row.livemode ? registrarExpiry(row.hostname) : null]);
  if (!sales.open) throw new RegistrarFailure(true, sales.code ?? "buying_paused", sales.message);
  if (!row.livemode) return;
  if (now?.gone) throw new RegistrarFailure(true, "domain_not_registered");
  if (!now?.expires || !cost) throw new RegistrarFailure(true, "registration_preflight_failed");
  if (wasRenewed(row.renews_from!, now.expires)) throw new RegistrarFailure(true, "already_renewed");
  if (cost.years !== row.years || Math.round(cost.price * 100) !== registrarCost(row)) throw new RegistrarFailure(true, "registration_quote_changed");
}
/** What must still be true at the moment of buying, asked again because time has passed since checkout. */
async function readyToRegister(row: DomainPurchase) {
  if (row.kind === "renewal") return readyToRenew(row);
  const [sales, [quote]] = await Promise.all([domainSales({ fresh: true }), row.livemode ? searchDomain(row.hostname) : [null]]);
  if (!sales.open) throw new RegistrarFailure(true, sales.code ?? "buying_paused", sales.message);
  if (!row.livemode) return;
  if (quote?.available === false) throw new RegistrarFailure(true, "domain_not_available");
  if (!quote?.available || quote.price === undefined) throw new RegistrarFailure(true, "registration_preflight_failed");
  if (quote.years !== row.years || Math.round(quote.price * 100) !== registrarCost(row)) throw new RegistrarFailure(true, "registration_quote_changed");
}

export async function advanceDomainPurchase(row: DomainPurchase): Promise<DomainPurchase> {
  if (row.origin !== new URL(getEnv().APP_URL).origin || row.livemode !== /^(sk|rk)_live_/.test(getEnv().STRIPE_SECRET_KEY)) throw new HttpError(409, "Purchase belongs to another payment environment.");
  if (row.status === "paid") {
    const claim = await claimDomainRegistration(row.id);
    if (!claim) return row;
    row = claim;
    let submitted = false, orderId = "";
    try {
      await readyToRegister(row);
      submitted = true;
      orderId = await submitDomainRegistration(row);
    } catch (error) {
      const failure = error instanceof RegistrarFailure ? error : new RegistrarFailure(!submitted, submitted ? "registration_confirmation_pending" : "registration_preflight_failed");
      if (!submitted || failure.definitive) row = await registrationFailed(row, failure.code, failure.detail);
      else {
        logDomainFailure("registration", row, failure.code, failure.detail);
        row = await updateDomainPurchase(row, { status: "registration_unknown", failure_code: failure.code, failure_message: failure.detail });
      }
      // The merchant's money first, then everyone else's orders.
      if (row.status === "registration_failed") row = await returnPayment(row);
      if (failure.account) await closeDomainSales(failure.code, failure.detail).catch((cause: unknown) => console.error("Domain sales could not be closed", cause instanceof Error ? cause.message.slice(0, 160) : ""));
      return tellMerchant(row);
    }
    row = await updateDomainPurchase(row, { registrar_order_id: orderId, status: "registration_pending" });
    // Live orders are reconciled in a separate request, keeping the webhook inside its execution budget.
    if (row.livemode) return row;
  } else if (row.status === "registering" && Date.now() - Date.parse(row.updated_at) > 5 * 60000) {
    logDomainFailure("registration", row, "registration_confirmation_pending");
    row = await updateDomainPurchase(row, { status: "registration_unknown", failure_code: "registration_confirmation_pending" });
  }
  if (row.status === "registration_pending") {
    try {
      const order = await domainRegistrationStatus(row);
      if (order.status === "completed") row = await registered(row);
      else if (order.status === "failed") row = await registrationFailed(row, order.code, order.message);
      // A hold lasts about 7 days. Charge before it ends; if the order fails after that, the money is refunded.
      else if (since(row) > 5 * 24 * HOUR) row = await chargeHold(row);
    } catch (error) {
      // Retain the order reference; status lookup errors never trigger another purchase.
      logDomainFailure("registration", row, error instanceof RegistrarFailure ? error.code : "order_status_failed");
    }
  } else if (row.status === "registration_unknown") row = await settleUnanswered(row);
  if (row.status === "registration_failed" || row.status === "refund_pending") row = await returnPayment(row);
  if (row.status === "registered") { row = await chargeHold(row); await Promise.all([connectRegisteredDomain(row), noteExpiry(row)]); }
  return tellMerchant(row);
}
/** One email, once the money's way back is known. An unsent one is tried again by the 5-minute job. */
export async function tellMerchant(row: DomainPurchase) {
  if (row.status !== "refunded" || row.failure_emailed_at) return row;
  // Stripe usually says within minutes whether it's a reversal or a refund, and the email has to explain which.
  if (!row.refund_kind && Date.now() - Date.parse(row.returned_at ?? row.updated_at) < HOUR) return row;
  const { data } = await table().update({ failure_emailed_at: new Date().toISOString() }).eq("id", row.id).is("failure_emailed_at", null).select("*").maybeSingle();
  if (!data) return row;
  if (await sendDomainFailureEmail(data).catch(() => false)) return data;
  logDomainFailure("notice", row, "email_not_sent");
  await table().update({ failure_emailed_at: null }).eq("id", row.id);
  return row;
}

/** Called only after the existing Stripe webhook verifies its signature/account/mode. */
export async function handleDomainPurchaseEvent(event: Stripe.Event): Promise<void> {
  const session = event.data.object as Stripe.Checkout.Session;
  if (session.object !== "checkout.session" || session.metadata?.app !== DOMAIN_PURCHASE_APP) return;
  const { data: row, error } = await table().select("*").eq("id", session.metadata.purchase_id ?? "").maybeSingle();
  if (error) throw new Error("Domain purchase lookup failed");
  if (!row || row.origin !== new URL(getEnv().APP_URL).origin || row.livemode !== event.livemode) return;
  if (event.type === "checkout.session.async_payment_failed" && row.status === "checkout_pending" && row.stripe_session_id === session.id) {
    // Binding revalidates identity and amount without treating an unpaid event as payment success.
    await bindDomainCheckout(row, session);
    await updateDomainPurchase(row, { status: "expired", failure_code: "payment_failed", contact: null }); return;
  }
  if (event.type === "checkout.session.expired" && row.status === "checkout_pending" && row.stripe_session_id === session.id) {
    await updateDomainPurchase(row, { status: "expired", contact: null }); return;
  }
  if (!["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event.type) || !(await securedPayment(row, session))) return;
  // Recover a lost create-checkout response using the signed matching session, never a browser-supplied session ID.
  const bound = row.stripe_session_id ? row : await bindDomainCheckout(row, session);
  await recordDomainPayment(bound, session);
  const { data: paid, error: paidError } = await table().select("*").eq("id", row.id).single();
  if (paidError || !paid) throw new Error("Domain payment record unavailable");
  await advanceDomainPurchase(paid);
}
