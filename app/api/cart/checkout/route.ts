import { enforceRateLimit } from "@/lib/rate-limit";
import { apiError, jsonObject, HttpError } from "@/lib/http";
import { startCartCheckout } from "@/lib/cart-checkout";
import { siteDomain } from "@/lib/site-domains";
import { getEnv } from "@/lib/env";
import { tagCheckoutAffiliate } from "@/lib/affiliates";
import { tagCheckoutLink } from "@/lib/short-links";
import { rememberCheckout } from "@/lib/visits";
import { after } from "next/server";
import { reminderEmail, setBagReminder } from "@/lib/bag-reminders";
import { askedInBag, continueBag } from "@/lib/bag-follow-up";
import { rememberPinterestAttribution } from "@/lib/pinterest";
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
      body.country,
      body.code,
    );
    await Promise.all([
      setBagReminder(body.checkoutId, body.storeId, reminder),
      tagCheckoutAffiliate(body.checkoutId, req.headers.get("cookie")),
      tagCheckoutLink(body.checkoutId, body.storeId, body.storefrontId, req.headers.get("cookie")),
      rememberCheckout(req, body.checkoutId, { storeId: body.storeId, storefrontId: body.storefrontId }),
      // Pinterest conversions: only when the storefront sends them and the shopper hasn't opted out.
      typeof body.storeId === "string" ? rememberPinterestAttribution(req, body.storeId, body.storefrontId, body.checkoutId).catch(() => {}) : null,
    ]);
    // Once the shopper is on their way to pay: nothing here may hold up or stop a checkout.
    if (body.restored || (reminder && body.marketing === true)) after(async () => {
      await continueBag(body.restored, body.checkoutId, body.storeId);
      if (reminder && body.marketing === true) await askedInBag(body.storeId, body.storefrontId, body.checkoutId, reminder);
    });
    return Response.json({ url: checkoutUrl }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error);
  }
}
