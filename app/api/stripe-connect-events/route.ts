import { getStripe } from "@/lib/stripe";
import { findAccountConnection, refreshConnection, stripeLivemode } from "@/lib/payment-connections";
import { logStripeFailure } from "@/lib/stripe-account-v2";

export const runtime = "nodejs";
export const maxDuration = 60;
export const ACCOUNT_EVENTS = ["v2.core.account[requirements].updated", "v2.core.account[configuration.merchant].capability_status_updated", "v2.core.account.closed"];
export async function POST(req: Request) {
  const signature = req.headers.get("stripe-signature"), secret = process.env.STRIPE_CONNECT_V2_WEBHOOK_SECRET?.trim();
  if (!signature) return Response.json({ error: "Missing signature" }, { status: 400 });
  if (!secret) return Response.json({ error: "Webhook not configured" }, { status: 503 });
  let notification;
  try { notification = getStripe().parseEventNotification(await req.text(), signature, secret); }
  catch { return Response.json({ error: "Invalid signature" }, { status: 400 }); }
  if (!ACCOUNT_EVENTS.includes(notification.type)) return Response.json({ received: true });
  const related = "related_object" in notification ? notification.related_object : null;
  if (!related || !("id" in related) || typeof related.id !== "string" || related.type !== "v2.core.account" || !/^acct_[A-Za-z0-9]+$/.test(related.id)) return Response.json({ received: true });
  try {
    const connection = await findAccountConnection(related.id, stripeLivemode());
    // Notifications are signals to read fresh account state, never trusted capability snapshots.
    if (connection && connection.integration !== "oauth") await refreshConnection(connection);
  } catch (error) {
    logStripeFailure("account-event", error);
    return Response.json({ error: "Stripe account update needs another attempt." }, { status: 500 });
  }
  return Response.json({ received: true });
}
