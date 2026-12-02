import { enforceRateLimit } from "@/lib/rate-limit";
import { apiError, jsonObject, HttpError } from "@/lib/http";
import { startCartCheckout } from "@/lib/cart-checkout";
import { siteDomain } from "@/lib/site-domains";
import { getEnv } from "@/lib/env";
import { tagCheckoutAffiliate } from "@/lib/affiliates";
import { reminderEmail, setBagReminder } from "@/lib/bag-reminders";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(req: Request) {
  try {
    await enforceRateLimit(req, "checkout");
    const origin = req.headers.get("origin"),
      url = new URL(req.url);
    const body = await jsonObject(req, 12000);
    const domain =
      origin !== new URL(getEnv().APP_URL).origin
        ? await siteDomain(url.hostname)
        : null;
    if (
      origin !== new URL(getEnv().APP_URL).origin &&
      (origin !== url.origin ||
        url.protocol !== "https:" ||
        domain?.storeId !== body.storeId ||
        domain?.storefrontId !== body.storefrontId)
    )
      throw new HttpError(403, "Open checkout from the store.");
    const reminder = reminderEmail(body.reminderEmail);
    const checkoutUrl = await startCartCheckout(
      body.storeId,
      body.checkoutId,
      body.items,
      body.storefrontId,
      reminder,
    );
    await Promise.all([
      setBagReminder(body.checkoutId, body.storeId, reminder),
      tagCheckoutAffiliate(body.checkoutId, req.headers.get("cookie")),
    ]);
    return Response.json({ url: checkoutUrl }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error);
  }
}
