import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { requireWorkspace } from "@/lib/workspace";
import { requireApp } from "@/lib/workspace-apps";
import { getEnv } from "@/lib/env";
import { pinterestAuthorizeUrl } from "@/lib/pinterest";

export const runtime = "nodejs";
const COOKIE = "pin_oauth";

/** Starts connecting a workspace's Pinterest account: Pinterest asks the owner to approve, then returns to the callback. */
export async function GET() {
  const env = getEnv();
  try {
    const { storeId } = await requireWorkspace();
    await requireApp(storeId, "pinterest");
    const state = randomBytes(24).toString("base64url");
    (await cookies()).set(COOKIE, `${state}.${storeId}`, {
      httpOnly: true, secure: env.APP_URL.startsWith("https:"), sameSite: "lax", path: "/api/admin/pinterest", maxAge: 600,
    });
    return new Response(null, { status: 303, headers: { Location: pinterestAuthorizeUrl(state), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return new Response(null, { status: 303, headers: { Location: new URL(`/admin/pinterest?pinterest=error&message=${encodeURIComponent(message.slice(0, 160))}`, env.APP_URL).toString(), "Cache-Control": "no-store" } });
  }
}
