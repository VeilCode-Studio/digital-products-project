import { apiError, jsonObject, HttpError } from "@/lib/http";
import { startCartCheckout } from "@/lib/cart-checkout";
import { siteDomain } from "@/lib/site-domains";
import { getEnv } from "@/lib/env";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(req: Request) {
  try {
    const origin = req.headers.get("origin"),
      url = new URL(req.url);
    const body = await jsonObject(req, 12000);
    if (
      origin !== new URL(getEnv().APP_URL).origin &&
      (origin !== url.origin ||
        url.protocol !== "https:" ||
        (await siteDomain(url.hostname))?.storeId !== body.storeId)
    )
      throw new HttpError(403, "Open checkout from the store.");
    return Response.json(
      {
        url: await startCartCheckout(body.storeId, body.checkoutId, body.items),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}
