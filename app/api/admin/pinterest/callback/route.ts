import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { requireWorkspace } from "@/lib/workspace";
import { requireApp } from "@/lib/workspace-apps";
import { getEnv } from "@/lib/env";
import { HttpError } from "@/lib/http";
import { connectPinterest } from "@/lib/pinterest";

export const runtime = "nodejs";
export const maxDuration = 60;
const COOKIE = "pin_oauth";

/** Pinterest's return after the owner approves (or declines) the connection. Register this address on the Pinterest app. */
export async function GET(req: Request) {
  const env = getEnv(), jar = await cookies(), params = new URL(req.url).searchParams;
  const saved = jar.get(COOKIE)?.value ?? "";
  jar.set(COOKIE, "", { httpOnly: true, secure: env.APP_URL.startsWith("https:"), sameSite: "lax", path: "/api/admin/pinterest", maxAge: 0 });
  let query = "pinterest=connected";
  try {
    const { storeId, ownerId } = await requireWorkspace();
    await requireApp(storeId, "pinterest");
    const [state, cookieStore] = saved.split(".");
    const given = params.get("state") ?? "";
    // The state ties the return to this browser and this workspace, so one owner's approval can't land in another's.
    if (!state || cookieStore !== storeId || given.length !== state.length || !timingSafeEqual(Buffer.from(given), Buffer.from(state)))
      throw new HttpError(400, "That Pinterest approval expired. Press Connect Pinterest again.");
    if (params.get("error") || !params.get("code")) query = "pinterest=declined";
    else await connectPinterest(storeId, ownerId, params.get("code")!);
  } catch (error) {
    query = `pinterest=error&message=${encodeURIComponent((error instanceof HttpError ? error.message : "Pinterest couldn't be connected. Please try again.").slice(0, 160))}`;
    if (!(error instanceof HttpError)) console.error("Pinterest connect failed", error instanceof Error ? error.message.slice(0, 200) : "");
  }
  return new Response(null, { status: 303, headers: { Location: new URL(`/admin/pinterest?${query}`, env.APP_URL).toString(), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
