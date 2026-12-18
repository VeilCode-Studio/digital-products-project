import { cookies } from "next/headers";
import { requireWorkspace } from "@/lib/workspace";
import { apiError, sameOrigin, HttpError, jsonObject } from "@/lib/http";
import { getEnv } from "@/lib/env";
import { connectEnabled, currentStripeConnection, oauthAvailable, refreshConnection, stripeLivemode } from "@/lib/payment-connections";
import { CONNECT_COOKIE, CONNECT_TTL, disconnectStripe, startStripeConnection } from "@/lib/stripe-connect";
import { startStripeOAuth } from "@/lib/stripe-oauth";
import { logStripeFailure } from "@/lib/stripe-account-v2";

export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(req: Request, { params }: { params: Promise<{ action: string }> }) {
  try {
    sameOrigin(req);
    const { ownerId, storeId } = await requireWorkspace();
    if (!connectEnabled()) throw new HttpError(503, "Stripe connections are not enabled yet.");
    const { action } = await params;
    if (action === "start" || action === "start-oauth") {
      const body = await jsonObject(req, 1000);
      const connection = await currentStripeConnection(storeId);
      const headers = { "Cache-Control": "no-store" };
      if (connection?.status === "connected") throw new HttpError(409, "Stripe is already connected to this store.");
      if (connection?.status === "restricted" && connection.integration === "oauth_link") {
        const url = stripeLivemode() ? "https://dashboard.stripe.com/" : "https://dashboard.stripe.com/test/dashboard";
        return Response.json({ url }, { headers });
      }
      const resumeNewAccount = connection?.status === "restricted" && connection.integration !== "oauth";
      const { state, url } = !resumeNewAccount && (action === "start-oauth" || oauthAvailable())
        ? await startStripeOAuth(ownerId, storeId, body.country)
        : await startStripeConnection(ownerId, storeId, body.country);
      (await cookies()).set(CONNECT_COOKIE, state, { httpOnly: true, secure: getEnv().APP_URL.startsWith("https:"), sameSite: "lax", path: "/api/admin/payments/stripe", maxAge: CONNECT_TTL });
      return Response.json({ url }, { headers });
    }
    if (action === "disconnect") await disconnectStripe(ownerId, storeId);
    else if (action === "refresh") {
      const connection = await currentStripeConnection(storeId);
      if (connection) await refreshConnection(connection);
    } else throw new HttpError(404, "Payment action not found.");
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof HttpError) return apiError(error);
    logStripeFailure("payment-action", error);
    return apiError(new HttpError(503, "Stripe setup is temporarily unavailable. Please try again."));
  }
}
