import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { deliveryAnswer } from "@/lib/delivery-check";
import { launchStatus, publishSavedStorefront } from "@/lib/launch";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };

/** "Get your first sale" for one product: how it stands with each way of promoting it. */
export async function GET(req: Request) {
  try {
    const { storeId } = await requireWorkspace();
    return Response.json(await launchStatus(storeId, new URL(req.url).searchParams.get("product")), { headers });
  } catch (error) { return apiError(error); }
}

/** Publishes the product's storefront from the panel, when shoppers can't open the product without it. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId, ownerId } = await requireWorkspace();
    const body = await jsonObject(req, 250_000);
    if (body.action !== "publish-storefront") throw new HttpError(400, "Unknown action.");
    return Response.json(await publishSavedStorefront(storeId, ownerId, body.storefrontId, body.acknowledged, deliveryAnswer(body.deliveryText)), { headers });
  } catch (error) { return apiError(error); }
}
