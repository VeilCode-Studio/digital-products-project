import { enforceRateLimit } from "@/lib/rate-limit";
import { apiError, jsonObject, HttpError } from "@/lib/http";
import { startGiftCardCheckout } from "@/lib/gift-cards";
import { siteDomain } from "@/lib/site-domains";
import { getEnv } from "@/lib/env";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Buying a gift card on a storefront (lib/gift-cards.ts): opens Stripe Checkout for it. */
export async function POST(req: Request) {
  try {
    await enforceRateLimit(req, "checkout");
    const origin = req.headers.get("origin"),
      url = new URL(req.url);
    const body = await jsonObject(req, 4000);
    // Same rule as the bag: from the platform, or from this storefront's own domain.
    const app = new URL(getEnv().APP_URL).origin;
    if (origin !== app) {
      const domain = await siteDomain(url.hostname);
      if (origin !== url.origin || url.protocol !== "https:" || domain?.storeId !== body.storeId || domain?.storefrontId !== body.storefrontId)
        throw new HttpError(403, "Open checkout from the store.");
    }
    return Response.json({ url: await startGiftCardCheckout(body) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error);
  }
}
