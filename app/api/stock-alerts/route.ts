import { apiError, HttpError, jsonObject } from "@/lib/http";
import { STORE_ID } from "@/lib/store-config";
import { STORE_UUID } from "@/lib/storefront-paths";
import { siteDomain } from "@/lib/site-domains";
import { domainProduct, shopperOrigin } from "@/lib/domains";
import { enforceRateLimit } from "@/lib/rate-limit";
import { requestStockAlert } from "@/lib/stock-alerts";

export const runtime = "nodejs";

/** "Email me when it's back" on a sold-out option (Back-in-stock alerts app). */
export async function POST(req: Request) {
  try {
    await shopperOrigin(req);
    await enforceRateLimit(req, "stock-alert");
    const body = await jsonObject(req, 2_000);
    const host = new URL(req.url).hostname;
    const domainStore = (await domainProduct(host))?.store_id ?? (await siteDomain(host))?.storeId;
    const storeId = domainStore ?? body.storeId ?? STORE_ID;
    if (typeof storeId !== "string" || !STORE_UUID.test(storeId) || (domainStore && body.storeId && body.storeId !== domainStore)) throw new HttpError(400, "Invalid store.");
    return Response.json(await requestStockAlert(body, storeId), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
