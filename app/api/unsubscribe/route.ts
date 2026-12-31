import { getEnv } from "@/lib/env";
import { STORE_UUID } from "@/lib/storefront-paths";
import { unsubscribe } from "@/lib/subscribers";

export const runtime = "nodejs";

/**
 * Unsubscribe. Mail apps send a one-click POST (RFC 8058, body "List-Unsubscribe=One-Click"); the
 * /unsubscribe page's button posts a form and is sent back to the page. A GET never unsubscribes,
 * so link scanners that open every URL in an email can't take anyone off the list.
 */
export async function POST(req: Request) {
  const { searchParams } = new URL(req.url);
  const token = searchParams.get("token"), shop = searchParams.get("shop");
  try { await unsubscribe(token, searchParams.get("e")); }
  catch { return new Response("Please try again shortly.", { status: 503, headers: { "Cache-Control": "no-store" } }); }
  const form = await req.formData().catch(() => null);
  if (form?.get("from") === "page") {
    const back = new URL("/unsubscribe", getEnv().APP_URL);
    back.searchParams.set("done", "1");
    if (shop && STORE_UUID.test(shop)) back.searchParams.set("shop", shop);
    return new Response(null, { status: 303, headers: { Location: back.toString(), "Cache-Control": "no-store" } });
  }
  return new Response(null, { status: 200, headers: { "Cache-Control": "no-store" } });
}
