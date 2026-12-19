import { apiError, HttpError, jsonObject } from "@/lib/http";
import { STORE_UUID } from "@/lib/storefront-paths";
import { siteDomain } from "@/lib/site-domains";
import { domainProduct, shopperOrigin } from "@/lib/domains";
import { enforceRateLimit } from "@/lib/rate-limit";
import { appInstalled } from "@/lib/workspace-apps";
import { countPopup, popupSignup } from "@/lib/popups";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };

/** Storefront pop-ups: count a view or click, or sign up for an email offer (which returns its code). */
export async function POST(req: Request) {
  try {
    await shopperOrigin(req);
    const body = await jsonObject(req, 2_000);
    const host = new URL(req.url).hostname;
    const domainStore = (await domainProduct(host))?.store_id ?? (await siteDomain(host))?.storeId;
    const storeId = domainStore ?? body.storeId;
    if (typeof storeId !== "string" || !STORE_UUID.test(storeId) || (domainStore && body.storeId && body.storeId !== domainStore)) throw new HttpError(400, "Invalid store.");
    if (!(await appInstalled(storeId, "popups").catch(() => false))) throw new HttpError(410, "This offer has ended.");
    if (body.action === "signup") {
      await enforceRateLimit(req, "popup-signup");
      return Response.json(await popupSignup(body, storeId), { headers });
    }
    await enforceRateLimit(req, "popup-track");
    await countPopup(body.popupId, storeId, body.action);
    return Response.json({ ok: true }, { headers });
  } catch (error) { return apiError(error); }
}
