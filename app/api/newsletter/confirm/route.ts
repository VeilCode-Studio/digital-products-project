import { getEnv } from "@/lib/env";
import { confirmNewsletter } from "@/lib/subscribers";

export const runtime = "nodejs";

/** The confirmation page's button. Only a POST confirms, so link scanners can't sign anyone up. */
export async function POST(req: Request) {
  const token = new URL(req.url).searchParams.get("token");
  const back = new URL("/newsletter/confirm", getEnv().APP_URL);
  try { back.searchParams.set(await confirmNewsletter(token) ? "done" : "invalid", "1"); }
  catch { return new Response("Please try again shortly.", { status: 503, headers: { "Cache-Control": "no-store" } }); }
  return new Response(null, { status: 303, headers: { Location: back.toString(), "Cache-Control": "no-store" } });
}
