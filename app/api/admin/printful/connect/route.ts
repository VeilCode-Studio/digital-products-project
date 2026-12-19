import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { requireWorkspace } from "@/lib/workspace";
import { requireApp } from "@/lib/workspace-apps";
import { getEnv } from "@/lib/env";
import { printfulAuthorizeUrl } from "@/lib/printful";

export const runtime = "nodejs";
const PRINTFUL_COOKIE = "pf_oauth";

/** Starts connecting a workspace's Printful account: Printful asks the owner to approve, then returns to the callback. */
export async function GET() {
  const env = getEnv();
  try {
    const { storeId } = await requireWorkspace();
    await requireApp(storeId, "printful");
    const state = randomBytes(24).toString("base64url");
    (await cookies()).set(PRINTFUL_COOKIE, `${state}.${storeId}`, {
      httpOnly: true, secure: env.APP_URL.startsWith("https:"), sameSite: "lax", path: "/api/admin/printful", maxAge: 600,
    });
    const location = printfulAuthorizeUrl(state, new URL("/api/admin/printful/callback", env.APP_URL).toString());
    return new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return new Response(null, { status: 303, headers: { Location: new URL(`/admin/printful?printful=error&message=${encodeURIComponent(message.slice(0, 160))}`, env.APP_URL).toString(), "Cache-Control": "no-store" } });
  }
}
