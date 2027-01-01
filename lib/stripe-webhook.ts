import { cleanProviderMessage, logDomainFailure } from "./domain-failure-log";
import { fulfillCart } from "./cart-fulfillment";
import { checkoutSettled } from "./checkout-settled";
import { discountFromSession } from "./discount-codes";
import type Stripe from "stripe";
import { getEnv } from "@/lib/env";
import { getStripe } from "@/lib/stripe";
import { findProductByPaymentLink } from "@/lib/products";
import { insertOrder } from "@/lib/orders";
import { issueToken } from "@/lib/tokens";
import { deliverOrder } from "@/lib/delivery";
import { findCheckout, validCheckoutSession, bindCheckoutSession } from "@/lib/checkout";
import { snapshotProduct, getCatalogProduct } from "@/lib/catalog";
import type { DeliveryProduct } from "@/lib/catalog.types";
import { findAccountConnection, refreshConnection, stripeLivemode } from "./payment-connections";
import { getSupabase } from "./supabase";
import { recordPhysicalOrder } from "./physical-orders";
import { adoptRecoveredSession, recordExpiredSession } from "./abandoned";
import { handleExpiredCart } from "./bag-reminders";
import { fulfillGiftCardPurchase, GIFT_CARD_APP, recordGiftCardRedemption } from "./gift-cards";
import { DOMAIN_TEST_APP } from "./domain-checkout";
import { DOMAIN_PURCHASE_APP } from "./domain-purchase-journal";
import { handleDomainPurchaseEvent } from "./domain-purchase-fulfillment";
import {handleBillingEvent} from './billing';

export async function handleStripeWebhook(req: Request, connected = false) {
  const env = getEnv();
  const stripe = getStripe();
  const signature = req.headers.get("stripe-signature");
  if (!signature) return Response.json({ error: "Missing signature" }, { status: 400 });
  const secret = connected ? process.env.STRIPE_CONNECT_WEBHOOK_SECRET?.trim() : env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return Response.json({ error: "Webhook not configured" }, { status: 503 });

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(await req.text(), signature, secret);
  } catch {
    return Response.json({ error: "Invalid signature" }, { status: 400 });
  }
  if ((connected && !event.account) || (!connected && event.account) ||
      (typeof event.livemode === "boolean" && event.livemode !== stripeLivemode())) return Response.json({ received: true });
  if(!connected){try{if(await handleBillingEvent(event))return Response.json({received:true,billing:true});}catch{return Response.json({error:'Subscription processing needs another attempt.'},{status:500});}}
  // Domain sandbox sessions are acknowledged by the signed webhook, but never fulfil merchandise,
  // send download emails, or register real domains. The owner result view reads Stripe's payment state.
  if (event.data.object.object === "checkout.session" && event.data.object.metadata?.app === DOMAIN_TEST_APP) {
    return Response.json({ received: true, domainTest: true });
  }
  if (!connected && event.data.object.object === "checkout.session" && event.data.object.metadata?.app === DOMAIN_PURCHASE_APP) {
    try { await handleDomainPurchaseEvent(event); }
    catch (error) {
      logDomainFailure("webhook", null, event.type, cleanProviderMessage(error instanceof Error ? error.message : null));
      return Response.json({ error: "Domain purchase processing needs another attempt." }, { status: 500 });
    }
    return Response.json({ received: true, domainPurchase: true });
  }
  let connection = null;
  if (connected) {
    try {
      connection = await findAccountConnection(event.account!, event.livemode);
      if (!connection) return Response.json({ received: true });
      if (event.type === "account.application.deauthorized") {
        // Do not let a delayed revocation undo a more recent authorization/check.
        if (typeof event.created === "number" && event.created < Math.floor(Date.parse(connection.updated_at) / 1000)) return Response.json({ received: true });
        const { error } = await getSupabase().from("payment_connections").update({ status: "disconnected", charges_enabled: false, payouts_enabled: false, updated_at: new Date().toISOString() })
          .eq("id", connection.id).eq("store_id", connection.store_id);
        if (error) throw new Error("Could not record account disconnection");
        return Response.json({ received: true });
      }
      if (event.type === "account.updated") {
        await refreshConnection(connection);
        return Response.json({ received: true });
      }
    } catch { return Response.json({ error: "Payment account update failed" }, { status: 500 }); }
  }
  if (event.type === "checkout.session.expired") {
    // An unpaid cart: keep Stripe's recovery link so the owner can follow up (lib/abandoned.ts).
    // A storefront bag also gets the one reminder its shopper asked for (lib/bag-reminders.ts).
    try {
      if (event.data.object.metadata?.app === "veilcode-cart") await handleExpiredCart(event.data.object, connection?.store_id);
      else await recordExpiredSession(event.data.object, connection?.store_id);
    } catch {
      return Response.json({ error: "Could not record the expired checkout" }, { status: 500 });
    }
    return Response.json({ received: true });
  }
  if (event.type !== "checkout.session.completed" && event.type !== "checkout.session.async_payment_succeeded") {
    return Response.json({ received: true });
  }
  let session = event.data.object;
  if (!checkoutSettled(session)) return Response.json({ received: true });
  const email = session.customer_details?.email;
  if (!email) {
    console.error("Paid checkout has no customer email", { sessionId: session.id });
    return Response.json({ received: true });
  }
  try {
    // A bought gift card: issue its code and email it (lib/gift-cards.ts). Nothing else to deliver.
    if (session.metadata?.app === GIFT_CARD_APP) { await fulfillGiftCardPurchase(session, connection); return Response.json({ received: true }); }
    // An order that spent a gift card: lower its balance and reissue the code for what's left. Each step
    // is safe to repeat, so a failure is logged rather than holding up the order's delivery.
    let giftCardFailed = false;
    try { await recordGiftCardRedemption(session, connection); }
    catch (error) { giftCardFailed = true; console.error("Gift card balance not updated; Stripe will retry", { sessionId: session.id, error: error instanceof Error ? error.message.slice(0, 200) : "" }); }
    // Delivery below is idempotent, so asking Stripe to retry only finishes the gift card update.
    const done = () => giftCardFailed ? Response.json({ error: "Gift card balance needs another attempt" }, { status: 500 }) : Response.json({ received: true });
    if (session.metadata?.app === "veilcode-cart") { await fulfillCart(session, connection); return done(); }
    let productId: string;
    let productSnapshot: DeliveryProduct | undefined;
    // Paid through a recovery link: a new session for the same reservation takes it over first. Stripe
    // may not copy our reference onto it, so it is restored from the reservation it recovered.
    const recovered = await adoptRecoveredSession(session, connection?.store_id);
    if (recovered) {
      session = {
        ...session, client_reference_id: recovered.id,
        metadata: { app: "veilcode-store", ...(recovered.kind === "physical" ? { kind: "physical" } : {}), checkout_id: recovered.id, product_id: recovered.product_id, store_id: recovered.store_id, ...session.metadata },
      };
    }
    if (session.metadata?.app === "veilcode-store" && session.metadata.checkout_id) {
      const checkout = await findCheckout(session.metadata.checkout_id, connection?.store_id);
      if (!checkout || !validCheckoutSession(session, checkout) ||
          (checkout.payment_connection_id ?? null) !== (connection?.id ?? null) ||
          (checkout.checkout_origin && checkout.checkout_origin !== new URL(env.APP_URL).origin)) {
        console.warn("Checkout does not match its reserved purchase", { sessionId: session.id });
        return done();
      }
      if (checkout.kind === "physical") {
        // Physical goods are shipped, never downloaded: record the order for fulfilment instead.
        if (!checkout.physical_snapshot || session.metadata.kind !== "physical") {
          console.warn("Physical checkout does not match its reservation", { sessionId: session.id });
          return done();
        }
        await bindCheckoutSession(checkout.id, session.id, connection?.store_id);
        await recordPhysicalOrder(session, checkout, email, connection);
        return done();
      }
      if (!checkout.product_snapshot) {
        console.warn("Digital checkout has no product snapshot", { sessionId: session.id });
        return done();
      }
      productId = checkout.product_id;
      productSnapshot = checkout.product_snapshot;
      await bindCheckoutSession(checkout.id, session.id, connection?.store_id);
    } else {
      if (connected) return done();
      // Optional compatibility for outstanding links created before this release.
      const linkId = typeof session.payment_link === "string" ? session.payment_link : session.payment_link?.id ?? null;
      const legacy = linkId ? findProductByPaymentLink(linkId) : undefined;
      if (!legacy) {
        console.warn("Checkout was not created by this store", { sessionId: session.id });
        return done();
      }
      productId = legacy[0];
      const catalog = await getCatalogProduct(productId);
      productSnapshot = catalog?.storage_path ? snapshotProduct(catalog) : undefined;
    }
    const token = issueToken();
    const { order, inserted } = await insertOrder({
      sessionId: session.id, productId, productSnapshot, email,
      amountTotal: session.amount_total, currency: session.currency, taxAmount: session.total_details?.amount_tax,
      tokenHash: token.hash, expiresAt: token.expiresAt,
      storeId: connection?.store_id, connectionId: connection?.id,
      ...await discountFromSession(session, connection?.store_id, connection?.external_account_id),
    });
    if (order.email_status !== "sent") {
      await deliverOrder({ order, initialToken: inserted ? token : undefined });
    }
    return done();
  } catch {
    console.error("Checkout delivery failed; Stripe should retry", { sessionId: session.id });
    return Response.json({ error: "Delivery failed" }, { status: 500 });
  }
}
