import "server-only";
import type Stripe from "stripe";
import { Resend } from "resend";
import { randomUUID } from "node:crypto";
import { getEnv, getDeployment } from "./env";
import { getStripe } from "./stripe";
import { getSupabase } from "./supabase";
import {
  findCheckout,
  bindCheckoutSession,
  validCheckoutSession,
} from "./checkout";
import {
  claimDelivery,
  findOrder,
  releaseDelivery,
  type Order,
} from "./orders";
import { checkoutSettled } from "./checkout-settled";
import { discountFromSession } from "./discount-codes";
import { issueToken } from "./tokens";
import { buyerLocation, taxColumns } from "./tax";
import { senderName } from "./physical-email";
import { emailAllowed } from "./deployment-rules";
import { assertDownloadAvailable } from "./product-files";
import type { PaymentConnection } from "./payment.types";
import type { ShippingAddress } from "./catalog.types";
import { ORDERS_EMAIL } from "./platform-email";

const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export async function deliverCartOrder(
  input: Order,
  { force = false, email }: { force?: boolean; email?: string } = {},
) {
  const lock = randomUUID();
  const order = await claimDelivery(input.stripe_session_id, lock, force);
  if (!order) {
    const current = await findOrder(input.stripe_session_id);
    if (!force && current?.email_status === "sent") return current.email;
    throw Error("Order delivery is already in progress");
  }
  try {
    const cart = order.cart_snapshot;
    if (!cart) throw Error("Cart snapshot missing");
    const env = getEnv(),
      deployment = getDeployment(),
      recipient = email ?? order.email;
    if (
      !deployment.production &&
      !emailAllowed(recipient, deployment.emailAllowlist)
    )
      throw Error("Recipient is not allowed outside production");
    const links: { name: string; url: string }[] = [];
    const db = getSupabase();
    for (const line of cart.lines) {
      if (!line.digital) continue;
      await assertDownloadAvailable(
        line.digital.storagePath,
        "Restore this order’s file before resending.",
      );
      const token = issueToken();
      const saved = await db.from("cart_downloads").upsert(
        {
          order_id: order.id,
          store_id: order.store_id,
          product_id: line.productId,
          product_snapshot: line.digital,
          token_hash: token.hash,
          expires_at: token.expiresAt,
          ...(force ? { download_count: 0 } : {}),
        },
        { onConflict: "order_id,product_id" },
      );
      if (saved.error) throw Error("Could not save download access");
      links.push({
        name: line.name,
        url: `${env.APP_URL}/api/cart/download?token=${token.token}${cart.storefrontId ? `&shop=${cart.storefrontId}` : ""}`,
      });
    }
    const amount = new Intl.NumberFormat("en", {
      style: "currency",
      currency: cart.currency,
    }).format((order.amount_total ?? 0) / 100);
    const itemText = cart.lines
      .map((l) => `${l.quantity} × ${l.name}${l.label ? ` (${l.label})` : ""}`)
      .join("\n");
    const downloads = links.map((l) => `${l.name}: ${l.url}`).join("\n");
    const address = order.shipping_address;
    const addressText = address
      ? [
          address.name,
          address.line1,
          address.line2,
          [address.city, address.state, address.postal_code]
            .filter(Boolean)
            .join(", "),
          address.country,
        ]
          .filter(Boolean)
          .join("\n")
      : "";
    const subject = `${cart.brand}: your order is confirmed`;
    const text = `Thank you for your order.\n\n${itemText}\n\nTotal paid: ${amount}${addressText ? `\n\nShipping to:\n${addressText}\n\nWe’ll email tracking details when your physical items ship.` : ""}${downloads ? `\n\nYour downloads (links last 14 days, 5 downloads each):\n${downloads}` : ""}\n\nQuestions? Reply to this email.\n${cart.brand}`;
    const html = `<div style="font-family:system-ui,sans-serif;max-width:560px;color:#222;line-height:1.7"><h1 style="font-size:24px">Thank you for your order.</h1><p>${escape(cart.brand)}</p><ul>${cart.lines.map((l) => `<li>${escape(`${l.quantity} × ${l.name}${l.label ? ` (${l.label})` : ""}`)}</li>`).join("")}</ul><p><strong>Total paid: ${escape(amount)}</strong></p>${addressText ? `<h2 style="font-size:18px">Shipping to</h2><p>${escape(addressText).replace(/\n/g, "<br>")}</p><p>We’ll email tracking details when your physical items ship.</p>` : ""}${links.length ? `<h2 style="font-size:18px">Your downloads</h2><p>Each link lasts 14 days and includes 5 downloads.</p>${links.map((l) => `<p><a href="${escape(l.url)}">Download ${escape(l.name)}</a></p>`).join("")}` : ""}<p>Questions? Reply to this email.</p></div>`;
    const { data, error } = await new Resend(env.RESEND_API_KEY).emails.send(
      {
        from: `${senderName(cart.brand)} <${ORDERS_EMAIL}>`,
        replyTo: cart.supportEmail,
        to: recipient,
        subject: deployment.production ? subject : `[Preview] ${subject}`,
        html,
        text,
      },
      {
        idempotencyKey: `cart-delivery-${order.stripe_session_id}-${lock}`,
        signal: AbortSignal.timeout(15000),
      },
    );
    if (error || !data) throw Error("Order email was not accepted");
    const sent = await db
      .from("orders")
      .update({
        email: recipient,
        email_status: "sent",
        email_sent_at: new Date().toISOString(),
        delivery_lock_id: null,
        delivery_locked_until: null,
      })
      .eq("id", order.id)
      .eq("delivery_lock_id", lock)
      .select("id")
      .single();
    if (sent.error || !sent.data)
      throw Error("Could not mark cart delivery sent");
    return recipient;
  } catch (error) {
    await releaseDelivery(order.id, lock).catch(() => {});
    throw error;
  }
}
export async function fulfillCart(
  session: Stripe.Checkout.Session,
  connection: PaymentConnection | null,
) {
  if (
    !checkoutSettled(session) ||
    session.metadata?.app !== "veilcode-cart" ||
    !session.metadata.checkout_id ||
    !session.metadata.store_id ||
    !session.customer_details?.email
  )
    return;
  const storeId = session.metadata.store_id;
  if (connection && connection.store_id !== storeId) return;
  // An unconnected merchant never routes through the platform's account.
  if (!connection) {
    const { STORE_ID } = await import("./store-config");
    if (storeId !== STORE_ID) return;
  }
  const checkout = await findCheckout(session.metadata.checkout_id, storeId),
    cart = checkout?.cart_snapshot;
  if (
    !checkout ||
    !cart ||
    !validCheckoutSession(session, checkout) ||
    (checkout.payment_connection_id ?? null) !== (connection?.id ?? null) ||
    checkout.checkout_origin !== new URL(getEnv().APP_URL).origin
  )
    return;
  const prior = await findOrder(session.id);
  if (
    prior?.store_id === storeId &&
    (prior.payment_connection_id ?? null) === (connection?.id ?? null) &&
    prior.email_status === "sent"
  )
    return;
  const options = connection
    ? { stripeAccount: connection.external_account_id }
    : {};
  session = await getStripe().checkout.sessions.retrieve(
    session.id,
    {},
    options,
  );
  if (
    !checkoutSettled(session) ||
    !session.customer_details?.email ||
    !validCheckoutSession(session, checkout) ||
    session.metadata?.app !== "veilcode-cart" ||
    (cart.storefrontId && session.metadata?.storefront_id !== cart.storefrontId)
  )
    return;
  const paidItems = await getStripe().checkout.sessions.listLineItems(
    session.id,
    { limit: 100, expand: ["data.price.product"] },
    options,
  );
  if (paidItems.has_more || paidItems.data.length !== cart.lines.length) return;
  const expected = cart.lines
    .map(
      (l) =>
        `${l.productId}:${l.variantId ?? ""}:${l.quantity}:${l.unitAmount}`,
    )
    .sort();
  const actual = paidItems.data
    .map((l) => {
      const p = l.price?.product;
      return p &&
        typeof p !== "string" &&
        !("deleted" in p) &&
        p.metadata.store_id === storeId &&
        l.currency === cart.currency
        ? `${p.metadata.product_id}:${p.metadata.variant_id ?? ""}:${l.quantity}:${l.price?.unit_amount}`
        : "invalid";
    })
    .sort();
  if (expected.some((v, i) => v !== actual[i])) return;
  const discount = session.total_details?.amount_discount ?? 0,
    shipping = session.total_details?.amount_shipping ?? 0,
    // Sales tax added by Stripe Tax (lib/tax.ts); shipping may carry part of it.
    tax = session.total_details?.amount_tax ?? 0;
  if (
    !Number.isSafeInteger(discount) ||
    discount < 0 ||
    discount > checkout.amount ||
    !Number.isSafeInteger(tax) ||
    tax < 0 ||
    shipping < cart.shippingAmount ||
    shipping > cart.shippingAmount + tax ||
    session.amount_total !== checkout.amount - discount + cart.shippingAmount + tax
  )
    return;
  await bindCheckoutSession(checkout.id, session.id, storeId);
  const raw = session.collected_information?.shipping_details;
  const a = raw?.address;
  if (cart.physical && (!a || a.country !== (cart.physical.country ?? "US") || !a.line1))
    throw Error("Paid physical cart has no valid shipping address");
  const address: ShippingAddress = {
    name: raw?.name ?? session.customer_details?.name ?? null,
    line1: a?.line1 ?? null,
    line2: a?.line2 ?? null,
    city: a?.city ?? null,
    state: a?.state ?? null,
    postal_code: a?.postal_code ?? null,
    country: a?.country ?? null,
    phone: session.customer_details.phone ?? null,
  };
  // The code counts as used, and its sale gets the credit, only because the order says so.
  const used = await discountFromSession(session, storeId, connection?.external_account_id ?? null);
  const token = issueToken();
  const primary = cart.lines.find((l) => l.productId === checkout.product_id)!;
  const saved = await getSupabase()
    .from("orders")
    .insert({
      stripe_session_id: session.id,
      store_id: storeId,
      payment_connection_id: connection?.id ?? null,
      kind: cart.physical ? "physical" : "digital",
      product_id: checkout.product_id,
      product_snapshot: primary.digital,
      cart_snapshot: cart,
      email: session.customer_details.email,
      amount_total: session.amount_total,
      ...taxColumns(session),
      ...buyerLocation(session, cart.physical ? address : null),
      currency: session.currency,
      download_token_hash: cart.physical ? null : token.hash,
      token_expires_at: cart.physical ? null : token.expiresAt,
      max_downloads: 5,
      email_status: "pending",
      ...(used.discountCode ? { discount_code: used.discountCode } : {}),
      ...(discount ? { discount_amount: discount } : {}),
      ...(cart.physical
        ? {
            physical_snapshot: {
              ...cart.physical,
              shipping: { ...cart.physical.shippingOptions[0] },
            },
            shipping_address: address,
            customer_name: address.name,
            fulfillment_status: "needs_ordering",
          }
        : {}),
    })
    .select("*")
    .single();
  if (saved.error && saved.error.code !== "23505")
    throw Error("Could not record cart order");
  const order = saved.data ?? (await findOrder(session.id));
  if (
    !order ||
    order.store_id !== storeId ||
    (order.payment_connection_id ?? null) !== (connection?.id ?? null)
  )
    throw Error("Cart order ownership does not match");
  if (order.email_status !== "sent") await deliverCartOrder(order);
  // Printed items go to the merchant’s Printful store (lib/printful.ts); this never throws.
  if (saved.data && order.kind === "physical") await (await import("./printful")).queuePrintfulOrder(order);
  // Pinterest Conversions API for the storefront (lib/pinterest.ts): sent once per order; never throws.
  if (saved.data) await (await import("./pinterest")).queuePinterestPurchase(order, checkout);
}
