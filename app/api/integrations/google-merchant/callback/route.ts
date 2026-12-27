import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { requireWorkspace } from "@/lib/workspace";
import { requireApp } from "@/lib/workspace-apps";
import { getEnv } from "@/lib/env";
import { HttpError } from "@/lib/http";
import { connectGoogleMerchant } from "@/lib/google-merchant";

export const runtime = "nodejs";
export const maxDuration = 60;
const COOKIE = "gm_oauth", PATH = "/api/integrations/google-merchant";

/** Google's return after the owner approves (or declines). This address is saved on the Google client; don't move it. */
export async function GET(req: Request) {
  const env = getEnv(), jar = await cookies(), params = new URL(req.url).searchParams;
  const saved = jar.get(COOKIE)?.value ?? "";
  jar.set(COOKIE, "", { httpOnly: true, secure: env.APP_URL.startsWith("https:"), sameSite: "lax", path: PATH, maxAge: 0 });
  let query = "google=connected";
  try {
    const { storeId, ownerId } = await requireWorkspace();
    await requireApp(storeId, "google_merchant");
    const [state, cookieStore] = saved.split(".");
    const given = Buffer.from(params.get("state") ?? ""), expected = Buffer.from(state ?? "");
    // The state ties the return to this browser and this workspace, so one owner's approval can't land in another's.
    if (!expected.length || cookieStore !== storeId || given.length !== expected.length || !timingSafeEqual(given, expected))
      throw new HttpError(400, "That Google approval expired. Press Connect Google again.");
    if (params.get("error") || !params.get("code")) query = "google=declined";
    else await connectGoogleMerchant(storeId, ownerId, params.get("code")!);
  } catch (error) {
    query = `google=error&message=${encodeURIComponent((error instanceof HttpError ? error.message : "Google couldn't be connected. Please try again.").slice(0, 200))}`;
    if (!(error instanceof HttpError)) console.error("Google Merchant connect failed", error instanceof Error ? error.name : "");
  }
  return new Response(null, { status: 303, headers: { Location: new URL(`/admin/google-merchant?${query}`, env.APP_URL).toString(), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
