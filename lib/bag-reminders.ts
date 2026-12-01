import "server-only";
import type Stripe from "stripe";
import { Resend } from "resend";
import { getSupabase } from "./supabase";
import { getDeployment, getEnv } from "./env";
import { emailAllowed } from "./deployment-rules";
import { senderName } from "./physical-email";
import { publicSiteUrl } from "./site-domains";
import { validEmail } from "./subscribers";
import { HttpError } from "./http";
import { STORE_UUID } from "./storefront-paths";
import type { Checkout } from "./catalog.types";
import type { CartSelection } from "./cart-types";

// Bag reminders: in a storefront's bag, a shopper can leave their email for one reminder if they don't
// finish checking out. Stripe tells us when an unpaid checkout expires (24 hours after it opened); we
// then send a single email with a link that puts the same items back in their bag. Nothing else is ever
// sent to that address, and the reminder is claimed in the database first so it can only go out once.

export const REMINDER_CONSENT = "Email me a link to this bag if I don't finish checking out.";

const money = (amount: number, currency: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency }).format(amount / 100);
function escape(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** A reminder address from the bag, or null when none (or an invalid one) was given. */
export function reminderEmail(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return null;
  const email = value.trim().toLowerCase();
  if (!validEmail(email)) throw new HttpError(400, "Check the email address for your bag reminder.");
  return email;
}

/** Saves the reminder address on a storefront checkout that hasn't been reminded yet. */
export async function setBagReminder(checkoutId: unknown, storeId: unknown, email: string | null) {
  if (!email || typeof checkoutId !== "string" || typeof storeId !== "string") return;
  const { error } = await getSupabase().from("checkouts").update({ reminder_email: email })
    .eq("id", checkoutId).eq("store_id", storeId).is("reminder_sent_at", null).not("cart_snapshot", "is", null);
  if (error) console.error("Bag reminder not saved", error.message?.slice(0, 200) ?? "");
}

/** The link that refills the bag: the storefront's shop page with the checkout to restore. */
export async function restoreLink(checkout: Pick<Checkout, "id" | "store_id" | "cart_snapshot">) {
  const base = await publicSiteUrl(checkout.store_id, checkout.cart_snapshot?.storefrontId);
  return `${base}/shop?bag=${checkout.id}`;
}

export function buildReminderEmail(checkout: Pick<Checkout, "cart_snapshot" | "currency">, link: string) {
  const snapshot = checkout.cart_snapshot!;
  const brand = snapshot.brand || "Our store";
  const lines = snapshot.lines.map((l) => `${l.quantity} × ${l.name}${l.label ? ` (${l.label})` : ""}`);
  const total = money(snapshot.lines.reduce((n, l) => n + l.unitAmount * l.quantity, 0), checkout.currency);
  return {
    subject: `You left something in your bag at ${brand}`,
    html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#171717;max-width:560px">
<p>Your bag at <strong>${escape(brand)}</strong> is still waiting for you:</p>
<ul>${lines.map((l) => `<li>${escape(l)}</li>`).join("")}</ul>
<p>Subtotal: <strong>${escape(total)}</strong></p>
<p><a style="display:inline-block;background:#171717;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:600" href="${escape(link)}">Return to your bag</a></p>
<p style="font-size:12px;color:#737373">You asked for this one reminder when you left your email in the bag. We won't email this address again about it.</p>
</div>`,
    text: `Your bag at ${brand} is still waiting for you:

${lines.map((l) => `- ${l}`).join("\n")}

Subtotal: ${total}

Return to your bag: ${link}

You asked for this one reminder when you left your email in the bag. We won't email this address again about it.`,
  };
}

/**
 * Called when Stripe reports an expired, unpaid storefront checkout. Records it as abandoned (with the
 * restore link, for the Orders page) and sends the one reminder the shopper asked for.
 */
export async function handleExpiredCart(session: Stripe.Checkout.Session, storeId?: string) {
  const checkoutId = session.metadata?.app === "veilcode-cart" ? session.metadata.checkout_id : null;
  const store = storeId ?? session.metadata?.store_id;
  if (!checkoutId || !store || session.payment_status === "paid") return false;
  const db = getSupabase();
  const { data: current, error } = await db.from("checkouts").select("*").eq("id", checkoutId).eq("store_id", store).eq("stripe_session_id", session.id).maybeSingle();
  if (error) throw new Error("Could not load the expired bag");
  const checkout = current as Checkout | null;
  if (!checkout?.cart_snapshot) return false;
  const link = await restoreLink(checkout);
  await db.from("checkouts").update({
    expired_at: new Date((session.expires_at ?? Date.now() / 1000) * 1000).toISOString(),
    recovery_url: link.startsWith("https://") ? link : null,
    recovery_email: checkout.reminder_email ?? null,
  }).eq("id", checkout.id).eq("store_id", store);
  if (!checkout.reminder_email || checkout.reminder_sent_at) return true;
  const deployment = getDeployment();
  if (!deployment.production && !emailAllowed(checkout.reminder_email, deployment.emailAllowlist)) {
    console.warn("Non-production email blocked: recipient is not on EMAIL_ALLOWLIST");
    return true;
  }
  // Claim the reminder first: a retried webhook finds it already taken and sends nothing.
  const { data: claimed } = await db.from("checkouts").update({ reminder_sent_at: new Date().toISOString() })
    .eq("id", checkout.id).eq("store_id", store).is("reminder_sent_at", null).select("id").maybeSingle();
  if (!claimed) return true;
  const message = buildReminderEmail(checkout, link);
  const { error: sendError } = await new Resend(getEnv().RESEND_API_KEY).emails.send({
    from: `${senderName(checkout.cart_snapshot.brand)} <orders@mail.veilcode.studio>`,
    replyTo: checkout.cart_snapshot.supportEmail || "support@veilcode.studio",
    to: checkout.reminder_email,
    ...message,
    subject: deployment.production ? message.subject : `[${deployment.env === "preview" ? "Preview" : "Dev"}] ${message.subject}`,
  }, { idempotencyKey: `bag-reminder-${checkout.id}`, signal: AbortSignal.timeout(15_000) });
  if (sendError) {
    // Release the claim so Stripe's retry can try again.
    await db.from("checkouts").update({ reminder_sent_at: null }).eq("id", checkout.id).eq("store_id", store);
    throw new Error("Bag reminder could not be sent");
  }
  return true;
}

/** The items in a bag being restored from a reminder link. Empty once that bag has been paid for. */
export async function restoreBag(checkoutId: unknown, storeId: unknown): Promise<CartSelection[]> {
  if (typeof checkoutId !== "string" || !STORE_UUID.test(checkoutId) || typeof storeId !== "string" || !STORE_UUID.test(storeId)) return [];
  const db = getSupabase();
  const { data } = await db.from("checkouts").select("cart_snapshot, stripe_session_id").eq("id", checkoutId).eq("store_id", storeId).maybeSingle();
  const row = data as Pick<Checkout, "cart_snapshot" | "stripe_session_id"> | null;
  if (!row?.cart_snapshot) return [];
  if (row.stripe_session_id) {
    const { data: order } = await db.from("orders").select("id").eq("stripe_session_id", row.stripe_session_id).limit(1);
    if (order?.length) return [];
  }
  return row.cart_snapshot.lines.slice(0, 20).map((l) => ({ productId: l.productId, variantId: l.variantId, quantity: Math.min(10, Math.max(1, l.quantity)) }));
}
