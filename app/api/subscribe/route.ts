import { apiError, HttpError, jsonObject } from "@/lib/http";
import { STORE_ID } from "@/lib/store-config";
import { STORE_UUID } from "@/lib/storefront-paths";
import { siteDomain } from "@/lib/site-domains";
import { domainProduct, shopperOrigin } from "@/lib/domains";
import { subscribe } from "@/lib/subscribers";

export const runtime = "nodejs";

/** The free download form: emails the download link and, if ticked, joins the marketing list. */
export async function POST(req: Request) {
  try {
    await shopperOrigin(req);
    const body = await jsonObject(req, 2_000);
    const domain = await domainProduct(new URL(req.url).hostname);
    const whole=await siteDomain(new URL(req.url).hostname);
    const domainStore=domain?.store_id??whole?.storeId;
    const storeId = domainStore ?? body.storeId ?? STORE_ID;
    if (typeof storeId !== "string" || !STORE_UUID.test(storeId) || (domainStore && body.storeId && body.storeId !== domainStore)) throw new HttpError(400, "Invalid store.");
    return Response.json(await subscribe(body, storeId), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
