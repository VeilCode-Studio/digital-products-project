import { cookies } from "next/headers";
import { requireWorkspace } from "@/lib/workspace";
import { getEnv } from "@/lib/env";
import { completeStripeConnection, CONNECT_COOKIE } from "@/lib/stripe-connect";
import { logStripeFailure } from "@/lib/stripe-account-v2";

export const runtime = "nodejs";
export const maxDuration = 60;
export async function GET(req: Request) {
  const jar = await cookies();
  let status = "failed";
  try {
    const { ownerId, storeId } = await requireWorkspace();
    status = await completeStripeConnection(ownerId, new URL(req.url).searchParams, jar.get(CONNECT_COOKIE)?.value, storeId);
  } catch (error) { logStripeFailure("onboarding-return", error); }
  jar.set(CONNECT_COOKIE, "", { httpOnly: true, secure: getEnv().APP_URL.startsWith("https:"), sameSite: "lax", path: "/api/admin/payments/stripe", maxAge: 0 });
  return new Response(null, { status: 303, headers: {
    Location: new URL(`/admin/settings?payment=${status}`, getEnv().APP_URL).toString(),
    "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
  } });
}
