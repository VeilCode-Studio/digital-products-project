import "server-only";
import { Resend } from "resend";
import { arrivalDays, businessDays } from "./delivery-days";
import { getDeployment, getEnv } from "./env";
import { emailAllowed } from "./deployment-rules";
import type { Order } from "./orders";
import { emailButton } from "./email-button";
import { ORDERS_EMAIL, SUPPORT_EMAIL } from "./platform-email";
import { GIFT_CARD_PAYMENT } from "./code-scope";

// Order confirmation for physical stores. Each store sends under its own brand name, from the
// platform's verified domain, with replies going to the brand's support address.


function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}
function money(amount: number, currency: string) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: amount % 100 ? 2 : 0 }).format(amount / 100);
}
/** A display name safe for an email From header. */
export function senderName(brand: string) {
  const clean = brand.replace(/[^\p{L}\p{N} &'.-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 40);
  return clean || "Order update";
}

export function buildOrderConfirmation(order: Order) {
  const snapshot = order.physical_snapshot;
  const address = order.shipping_address;
  if (!snapshot || !address) throw new Error("Order is missing physical details");
  const currency = order.currency ?? snapshot.currency;
  const brand = snapshot.brand.name;
  const firstName = (order.customer_name ?? address.name ?? "").trim().split(/\s+/)[0] ?? "";
  const greeting = firstName ? `Thanks, ${firstName}!` : "Thanks for your order!";
  const items = snapshot.items.map((item) => ({
    title: item.variantLabel ? `${item.name} (${item.variantLabel})` : item.name,
    detail: `${item.quantity} × ${money(item.unitAmount, currency)}`,
  }));
  const shipping = snapshot.shipping;
  const arrival = arrivalDays(shipping, snapshot.processingDays ?? { min: 0, max: 0 });
  const shippingLine = shipping
    ? `${shipping.name}${shipping.amount ? ` · ${money(shipping.amount, currency)}` : " · Free"}${arrival ? ` · usually ${businessDays(arrival)} from ordering` : ""}`
    : null;
  const addressLines = [address.name, address.line1, address.line2, [address.city, address.state, address.postal_code].filter(Boolean).join(", "), address.country]
    .filter((line): line is string => !!line && !!line.trim());
  const total = order.amount_total !== null ? money(order.amount_total, currency) : null;
  const reference = order.stripe_session_id.slice(-8).toUpperCase();
  const subject = `${brand}: order confirmed`;

  const html = `<div style="font-family:system-ui,-apple-system,sans-serif;color:#171717;line-height:1.6;max-width:560px">
<p style="font-size:20px;font-weight:600;margin:0 0 8px">${escapeHtml(greeting)}</p>
<p>Your ${escapeHtml(brand)} order is confirmed. We're getting it ready and will email you a tracking link as soon as it ships.</p>
<table role="presentation" style="width:100%;border-collapse:collapse;margin:20px 0">
${items.map((item) => `<tr><td style="padding:10px 0;border-top:1px solid #e5e5e5">${escapeHtml(item.title)}</td><td style="padding:10px 0;border-top:1px solid #e5e5e5;text-align:right;white-space:nowrap">${escapeHtml(item.detail)}</td></tr>`).join("\n")}
${shippingLine ? `<tr><td colspan="2" style="padding:10px 0;border-top:1px solid #e5e5e5;color:#555">Shipping: ${escapeHtml(shippingLine)}</td></tr>` : ""}
${total ? `<tr><td style="padding:10px 0;border-top:1px solid #e5e5e5;font-weight:600">Total paid</td><td style="padding:10px 0;border-top:1px solid #e5e5e5;text-align:right;font-weight:600">${escapeHtml(total)}</td></tr>` : ""}
</table>
<p style="margin:0 0 4px;font-weight:600">Shipping to</p>
<p style="margin:0 0 20px;color:#333">${addressLines.map(escapeHtml).join("<br>")}</p>
<p>Something not right with your address or order? Reply to this email as soon as possible and we'll fix it before it ships.</p>
<p style="color:#777;font-size:13px">Order reference ${escapeHtml(reference)}</p>
<p>${escapeHtml(brand)}</p>
</div>`;
  const text = `${greeting}

Your ${brand} order is confirmed. We're getting it ready and will email you a tracking link as soon as it ships.

${items.map((item) => `${item.title}: ${item.detail}`).join("\n")}${shippingLine ? `\nShipping: ${shippingLine}` : ""}${total ? `\nTotal paid: ${total}` : ""}

Shipping to:
${addressLines.join("\n")}

Something not right with your address or order? Reply to this email as soon as possible and we'll fix it before it ships.

Order reference ${reference}
${brand}`;
  return { subject, html, text };
}

/** A universal tracking page when the carrier gave no link; 17TRACK covers most AliExpress carriers. */
export function trackingLink(trackingNumber: string, trackingUrl: string | null | undefined) {
  return trackingUrl || `https://t.17track.net/en#nums=${encodeURIComponent(trackingNumber)}`;
}

export function buildTrackingEmail(order: Order) {
  const snapshot = order.physical_snapshot;
  if (!snapshot || !order.tracking_number) throw new Error("Order has no tracking to send");
  const brand = snapshot.brand.name;
  const firstName = (order.customer_name ?? order.shipping_address?.name ?? "").trim().split(/\s+/)[0] ?? "";
  const link = trackingLink(order.tracking_number, order.tracking_url);
  const items = snapshot.items.map((item) => `${item.quantity} × ${item.variantLabel ? `${item.name} (${item.variantLabel})` : item.name}`);
  const carrier = order.tracking_carrier ? `${order.tracking_carrier} · ` : "";
  const arrival = arrivalDays(snapshot.shipping, snapshot.processingDays ?? { min: 0, max: 0 });
  const estimate = arrival
    ? `Most orders arrive within ${businessDays(arrival)} of ordering. Tracking can take a day or two to show the first update.`
    : "Tracking can take a day or two to show the first update.";
  const reference = order.stripe_session_id.slice(-8).toUpperCase();
  const subject = `${brand}: your order has shipped`;
  const html = `<div style="font-family:system-ui,-apple-system,sans-serif;color:#171717;line-height:1.6;max-width:560px">
<p style="font-size:20px;font-weight:600;margin:0 0 8px">${escapeHtml(firstName ? `Good news, ${firstName}!` : "Good news!")}</p>
<p>Your ${escapeHtml(brand)} order is on its way.</p>
<p style="margin:0;color:#333">${items.map(escapeHtml).join("<br>")}</p>
<p style="margin:20px 0 6px;color:#555">${escapeHtml(`${carrier}Tracking number ${order.tracking_number}`)}</p>
${emailButton("Track your order", link)}
<p style="color:#555">${escapeHtml(estimate)}</p>
<p>Questions about your delivery? Just reply to this email.</p>
<p style="color:#777;font-size:13px">Order reference ${escapeHtml(reference)}</p>
<p>${escapeHtml(brand)}</p>
</div>`;
  const text = `${firstName ? `Good news, ${firstName}!` : "Good news!"}

Your ${brand} order is on its way.

${items.join("\n")}

${carrier}Tracking number ${order.tracking_number}
Track your order: ${link}

${estimate}

Questions about your delivery? Just reply to this email.

Order reference ${reference}
${brand}`;
  return { subject, html, text };
}

/** Sends one email to an order's customer under the store's brand. Outside production only
 * allowlisted recipients receive email, and the subject says which environment sent it. */
async function sendToCustomer(order: Order, message: { subject: string; html: string; text: string }, idempotencyKey: string) {
  const env = getEnv();
  const deployment = getDeployment();
  if (!deployment.production && !emailAllowed(order.email, deployment.emailAllowlist)) {
    // Fail closed, as digital delivery does. Never log the address itself.
    console.warn("Non-production email blocked: recipient is not on EMAIL_ALLOWLIST", { sessionId: order.stripe_session_id });
    throw new Error("Recipient is not allowed outside production");
  }
  const brand = order.physical_snapshot!.brand;
  const { data, error } = await new Resend(env.RESEND_API_KEY).emails.send({
    from: `${senderName(brand.name)} <${ORDERS_EMAIL}>`,
    replyTo: brand.supportEmail ?? SUPPORT_EMAIL,
    to: order.email,
    ...message,
    subject: deployment.production ? message.subject : `[${deployment.env === "preview" ? "Preview" : "Dev"}] ${message.subject}`,
  }, { idempotencyKey, signal: AbortSignal.timeout(15_000) });
  if (error || !data) throw new Error("Email was not accepted by Resend");
}

export async function sendTrackingEmail(order: Order, { resend = false } = {}) {
  // One email per tracking number; an explicit resend from the owner always sends.
  await sendToCustomer(order, buildTrackingEmail(order),
    resend ? `tracking-${order.stripe_session_id}-${Date.now()}` : `tracking-${order.stripe_session_id}-${order.tracking_number}`);
}

export async function sendOrderConfirmation(order: Order) {
  if (order.cart_snapshot) { await (await import("./cart-fulfillment")).deliverCartOrder(order, { force: true }); return; }
  // One confirmation per order, even when Stripe retries the webhook.
  await sendToCustomer(order, buildOrderConfirmation(order), `order-confirmation-${order.stripe_session_id}`);
}

const longDate = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
/** "Friday, November 20" from YYYY-MM-DD. */
export function friendlyDate(day: string) { return longDate.format(new Date(`${day}T12:00:00Z`)); }

function firstNameOf(order: Order) {
  return (order.customer_name ?? order.shipping_address?.name ?? "").trim().split(/\s+/)[0] ?? "";
}
function itemLines(order: Order) {
  return order.physical_snapshot!.items.map((item) => `${item.quantity} × ${item.variantLabel ? `${item.name} (${item.variantLabel})` : item.name}`);
}
const WRAP = "font-family:system-ui,-apple-system,sans-serif;color:#171717;line-height:1.6;max-width:560px";

export type DelayNoticeInput = { shipBy: string; previousShipBy: string; reason: string; cancelUrl: string; needsConsent: boolean };

/**
 * Tells the customer their order is late, gives the new ship-by date, and offers a full refund.
 * `needsConsent` is set for a second delay or one beyond 30 days: then the customer must agree to wait.
 */
export function buildDelayNoticeEmail(order: Order, input: DelayNoticeInput) {
  const snapshot = order.physical_snapshot;
  if (!snapshot) throw new Error("Order is missing physical details");
  const brand = snapshot.brand.name;
  const firstName = firstNameOf(order);
  const greeting = firstName ? `Hi ${firstName},` : "Hello,";
  const reference = order.stripe_session_id.slice(-8).toUpperCase();
  const items = itemLines(order);
  const total = order.amount_total !== null ? money(order.amount_total, order.currency ?? snapshot.currency) : null;
  const opening = `We're sorry: your ${brand} order is taking longer than we expected, and won't ship by ${friendlyDate(input.previousShipBy)} as we promised.`;
  const estimate = `We now expect to ship it by ${friendlyDate(input.shipBy)}, and will email you a tracking link as soon as it does.`;
  const wait = input.needsConsent
    ? `If you're happy to wait, please reply to this email to let us know. If we don't hear from you by ${friendlyDate(input.shipBy)}, we'll cancel your order${order.amount_total === 0 && order.discount_code !== GIFT_CARD_PAYMENT ? "" : " and refund you in full"}.`
    : "If you're happy to wait, there's nothing you need to do.";
  const giftCard = order.discount_code === GIFT_CARD_PAYMENT ? order.discount_amount ?? 0 : 0;
  // An order a code brought to zero has nothing to refund, so the email doesn't promise one.
  const free = order.amount_total === 0 && !giftCard;
  const back = giftCard ? `, with ${money(giftCard, order.currency ?? snapshot.currency)} put back on your gift card` : "";
  const refund = free ? "If you'd rather not wait, you can cancel now. You paid nothing for this order, so there's nothing to refund."
    : order.amount_total === 0 ? `If you'd rather not wait, you can cancel now${back}.`
      : `If you'd rather not wait, you can cancel now for a full refund${total ? ` of ${total}` : ""}, including shipping${back}.`;
  const cancelLabel = free ? "Cancel my order" : "Cancel my order for a full refund";
  const footnote = `Order reference ${reference}. The cancel link works until your order ships.`;
  const subject = `${brand}: an update on your order`;
  const html = `<div style="${WRAP}">
<p style="font-size:20px;font-weight:600;margin:0 0 8px">${escapeHtml(greeting)}</p>
<p>${escapeHtml(opening)}</p>
${input.reason ? `<p style="padding:12px 14px;border-left:3px solid #d4d4d4;color:#333">${escapeHtml(input.reason)}</p>` : ""}
<p><strong>${escapeHtml(estimate)}</strong></p>
<p style="margin:0;color:#333">${items.map(escapeHtml).join("<br>")}</p>
<p style="margin-top:20px">${escapeHtml(wait)}</p>
<p>${escapeHtml(refund)}</p>
${emailButton(cancelLabel, input.cancelUrl)}
<p>Questions? Just reply to this email.</p>
<p style="color:#777;font-size:13px">${escapeHtml(footnote)}</p>
<p>${escapeHtml(brand)}</p>
</div>`;
  const text = [greeting, opening, input.reason, estimate, items.join("\n"), wait, `${refund}\n${cancelLabel}: ${input.cancelUrl}`, "Questions? Just reply to this email.", `${footnote}\n${brand}`]
    .filter(Boolean).join("\n\n");
  return { subject, html, text };
}

export async function sendDelayNotice(order: Order, input: DelayNoticeInput) {
  // Every notice is a deliberate act by the owner, so each one sends.
  await sendToCustomer(order, buildDelayNoticeEmail(order, input), `delay-${order.stripe_session_id}-${Date.now()}`);
}

export function buildCancellationEmail(order: Order, refundedAmount: number, giftCard = 0) {
  const snapshot = order.physical_snapshot;
  if (!snapshot) throw new Error("Order is missing physical details");
  const brand = snapshot.brand.name;
  const firstName = firstNameOf(order);
  const greeting = firstName ? `Hi ${firstName},` : "Hello,";
  const reference = order.stripe_session_id.slice(-8).toUpperCase();
  const amount = money(refundedAmount, order.currency ?? snapshot.currency);
  const returned = giftCard > 0 ? `${money(giftCard, order.currency ?? snapshot.currency)} is back on your gift card, and the same code works again.` : "";
  const lines = refundedAmount > 0 ? [
    `Your ${brand} order ${reference} is cancelled, and we've refunded ${amount} to the card you paid with.`,
    ...(returned ? [returned] : []),
    "Refunds usually show on your statement within 5 to 10 business days, depending on your bank.",
  ] : [`Your ${brand} order ${reference} is cancelled.`, returned || "You paid nothing for this order, so there's nothing to refund."];
  const closing = "We're sorry this one didn't work out. If you have any questions, just reply to this email.";
  const subject = `${brand}: your order is cancelled`;
  const html = `<div style="${WRAP}">
<p style="font-size:20px;font-weight:600;margin:0 0 8px">${escapeHtml(greeting)}</p>
${lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("\n")}
<p style="margin:0;color:#333">${itemLines(order).map(escapeHtml).join("<br>")}</p>
<p style="margin-top:20px">${escapeHtml(closing)}</p>
<p>${escapeHtml(brand)}</p>
</div>`;
  const text = [greeting, ...lines, itemLines(order).join("\n"), closing, brand].join("\n\n");
  return { subject, html, text };
}

export async function sendCancellationEmail(order: Order, refundedAmount: number, giftCard = 0) {
  await sendToCustomer(order, buildCancellationEmail(order, refundedAmount, giftCard), `cancelled-${order.stripe_session_id}`);
}

/** Tells the store owner a customer cancelled, so a supplier order can be stopped in time. */
export async function sendOwnerCancellationAlert(order: Order, ownerEmail: string, refundedAmount: number, giftCard = 0) {
  const env = getEnv();
  const deployment = getDeployment();
  if (!deployment.production && !emailAllowed(ownerEmail, deployment.emailAllowlist)) {
    console.warn("Non-production email blocked: owner address is not on EMAIL_ALLOWLIST", { sessionId: order.stripe_session_id });
    return;
  }
  const snapshot = order.physical_snapshot!;
  const reference = order.stripe_session_id.slice(-8).toUpperCase();
  const amount = money(refundedAmount, order.currency ?? snapshot.currency);
  const card = giftCard > 0 ? `${money(giftCard, order.currency ?? snapshot.currency)} went back on their gift card.` : "";
  const outcome = refundedAmount > 0 ? `, and was refunded ${amount}.${card ? ` ${card}` : ""}` : `. ${card || "They paid nothing for it, so there was nothing to refund."}`;
  const supplier = order.supplier_order_ref
    ? `You'd already ordered it from your supplier (${order.supplier_order_ref}). Cancel that order if you still can.`
    : order.fulfillment_status === "ordered" ? "You'd marked it as ordered from your supplier. Cancel that order if you still can." : "It hadn't been ordered from the supplier yet, so there's nothing else to do.";
  const link = new URL("/admin/fulfillment?status=cancelled", env.APP_URL).toString();
  const lines = [`${snapshot.brand.name}: the customer cancelled order ${reference} using the link in their delay notice${outcome}`, supplier];
  const subject = `Order ${reference} cancelled by the customer`;
  const { data, error } = await new Resend(env.RESEND_API_KEY).emails.send({
    from: `PodStore <${ORDERS_EMAIL}>`,
    to: ownerEmail,
    subject: deployment.production ? subject : `[${deployment.env === "preview" ? "Preview" : "Dev"}] ${subject}`,
    html: `<div style="${WRAP}">${lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("")}${emailButton("Open Fulfilment", link)}</div>`,
    text: `${lines.join("\n\n")}\n\nOpen Fulfilment: ${link}`,
  }, { idempotencyKey: `owner-cancelled-${order.stripe_session_id}`, signal: AbortSignal.timeout(15_000) });
  if (error || !data) throw new Error("Owner alert was not accepted by Resend");
}
