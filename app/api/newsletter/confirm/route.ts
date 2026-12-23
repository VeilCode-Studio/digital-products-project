import { STORE_UUID } from "@/lib/storefront-paths";
import { confirmNewsletter } from "@/lib/subscribers";

export const runtime = "nodejs";

/** The confirmation page's button. Only a POST confirms, so link scanners can't sign anyone up. */
export async function POST(req: Request) {
  // Back to the address they are on: a shop's own domain, or the platform's.
  const { searchParams, origin } = new URL(req.url);
  const back = new URL("/newsletter/confirm", origin);
  try {
    const joined = await confirmNewsletter(searchParams.get("token"));
    back.searchParams.set(joined ? "done" : "invalid", "1");
    const shop = joined ?? searchParams.get("shop");
    if (shop && STORE_UUID.test(shop)) back.searchParams.set("shop", shop);
  }
  catch { return new Response("Please try again shortly.", { status: 503, headers: { "Cache-Control": "no-store" } }); }
  return new Response(null, { status: 303, headers: { Location: back.toString(), "Cache-Control": "no-store" } });
}
