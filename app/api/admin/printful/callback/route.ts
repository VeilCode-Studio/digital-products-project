import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { requireWorkspace } from "@/lib/workspace";
import { requireApp } from "@/lib/workspace-apps";
import { getEnv } from "@/lib/env";
import { HttpError } from "@/lib/http";
import { connectPrintful } from "@/lib/printful";

export const runtime = "nodejs";
export const maxDuration = 60;
const COOKIE = "pf_oauth";

/** Printful's return after the owner approves (or declines) the connection. */
export async function GET(req: Request) {
  const env = getEnv(), jar = await cookies(), params = new URL(req.url).searchParams;
  const saved = jar.get(COOKIE)?.value ?? "";
  jar.set(COOKIE, "", { httpOnly: true, secure: env.APP_URL.startsWith("https:"), sameSite: "lax", path: "/api/admin/printful", maxAge: 0 });
  let query = "printful=connected";
  try {
    const { storeId, ownerId } = await requireWorkspace();
    await requireApp(storeId, "printful");
    const [state, cookieStore] = saved.split(".");
    const given = params.get("state") ?? "";
    if (!state || cookieStore !== storeId || given.length !== state.length || !timingSafeEqual(Buffer.from(given), Buffer.from(state)))
      throw new HttpError(400, "That Printful approval expired. Press Connect Printful again.");
    if (params.get("success") !== "1" || !params.get("code")) query = "printful=declined";
    else await connectPrintful(storeId, ownerId, params.get("code")!);
  } catch (error) {
    query = `printful=error&message=${encodeURIComponent((error instanceof HttpError ? error.message : "Printful couldn't be connected. Please try again.").slice(0, 160))}`;
    if (!(error instanceof HttpError)) console.error("Printful connect failed", error instanceof Error ? error.message.slice(0, 200) : "");
  }
  return new Response(null, { status: 303, headers: { Location: new URL(`/admin/printful?${query}`, env.APP_URL).toString(), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
