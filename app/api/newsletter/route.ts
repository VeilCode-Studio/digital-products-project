import { apiError, HttpError, jsonObject } from "@/lib/http";
import { STORE_UUID } from "@/lib/storefront-paths";
import { siteDomain } from "@/lib/site-domains";
import { domainProduct, shopperOrigin } from "@/lib/domains";
import { subscribeNewsletter } from "@/lib/subscribers";

export const runtime = "nodejs";

/** A storefront's newsletter block: emails a confirmation link (double opt-in). */
export async function POST(req: Request) {
  try {
    await shopperOrigin(req);
    const body = await jsonObject(req, 2_000);
    const host = new URL(req.url).hostname;
    const domainStore = (await domainProduct(host))?.store_id ?? (await siteDomain(host))?.storeId;
    const storeId = domainStore ?? body.storeId;
    if (typeof storeId !== "string" || !STORE_UUID.test(storeId) || (domainStore && body.storeId && body.storeId !== domainStore)) throw new HttpError(400, "Invalid store.");
    return Response.json(await subscribeNewsletter(body, storeId), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
