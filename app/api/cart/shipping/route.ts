import { enforceRateLimit } from "@/lib/rate-limit";
import { apiError, jsonObject, HttpError } from "@/lib/http";
import { parseCartItems } from "@/lib/cart-checkout";
import { estimateShipping } from "@/lib/shipping-estimate";
import { isShipCountry } from "@/lib/shipping-countries";
import { STORE_UUID } from "@/lib/storefront-paths";

export const runtime = "nodejs";
export const maxDuration = 60;

// What delivery will cost, for the bag and the product page. Reads only: checkout prices the order again.
export async function POST(req: Request) {
  try {
    await enforceRateLimit(req, "shipping");
    const body = await jsonObject(req, 12000);
    const { storeId, storefrontId } = body;
    if (typeof storeId !== "string" || !STORE_UUID.test(storeId) ||
        (storefrontId !== undefined && (typeof storefrontId !== "string" || !STORE_UUID.test(storefrontId))))
      throw new HttpError(400, "Refresh the page and try again.");
    const detected = req.headers.get("x-vercel-ip-country");
    const estimate = await estimateShipping(storeId, storefrontId as string | undefined, parseCartItems(body.items),
      isShipCountry(body.country) ? body.country : null, isShipCountry(detected) ? detected : null);
    return Response.json(estimate, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
