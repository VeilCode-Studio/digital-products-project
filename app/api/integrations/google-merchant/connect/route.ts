import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { requireWorkspace } from "@/lib/workspace";
import { requireApp } from "@/lib/workspace-apps";
import { getEnv } from "@/lib/env";
import { HttpError } from "@/lib/http";
import { googleMerchantAuthorizeUrl } from "@/lib/google-merchant";

export const runtime = "nodejs";
const COOKIE = "gm_oauth", PATH = "/api/integrations/google-merchant";

/** Starts connecting a workspace's Google Merchant Center: Google asks the owner to approve, then returns to the callback. */
export async function GET() {
  const env = getEnv();
  let location: string;
  try {
    const { storeId } = await requireWorkspace();
    await requireApp(storeId, "google_merchant");
    const state = randomBytes(24).toString("base64url");
    location = googleMerchantAuthorizeUrl(state);
    (await cookies()).set(COOKIE, `${state}.${storeId}`, { httpOnly: true, secure: env.APP_URL.startsWith("https:"), sameSite: "lax", path: PATH, maxAge: 600 });
  } catch (error) {
    const message = error instanceof HttpError ? error.message : "Google couldn't be opened. Please try again.";
    location = new URL(`/admin/google-merchant?google=error&message=${encodeURIComponent(message.slice(0, 200))}`, env.APP_URL).toString();
  }
  return new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
