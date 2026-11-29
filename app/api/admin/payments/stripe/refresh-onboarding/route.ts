import { cookies } from "next/headers";
import { requireWorkspace } from "@/lib/workspace";
import { getEnv } from "@/lib/env";
import { CONNECT_COOKIE, refreshStripeOnboarding } from "@/lib/stripe-connect";
import { logStripeFailure } from "@/lib/stripe-account-v2";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function GET(req: Request) {
  let location = new URL("/admin/settings?payment=failed", getEnv().APP_URL).toString();
  try {
    const { ownerId, storeId } = await requireWorkspace();
    location = await refreshStripeOnboarding(ownerId, new URL(req.url).searchParams, (await cookies()).get(CONNECT_COOKIE)?.value, storeId);
  } catch (error) { logStripeFailure("refresh-onboarding", error); }
  return new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
