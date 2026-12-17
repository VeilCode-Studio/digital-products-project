import { requireRecoveryWorkspace } from "@/lib/workspace";
import { apiError, sameOrigin, jsonObject, HttpError } from "@/lib/http";
import {
  startSubscription,
  billingPortal,
  cancelBillingCheckout,
  refreshBilling,
} from "@/lib/billing";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId, ownerId } = await requireRecoveryWorkspace(),
      body = await jsonObject(req, 1000);
    if (body.action === "checkout")
      return Response.json(
        {
          url: await startSubscription(
            storeId,
            ownerId,
            body.plan,
            body.interval,
            body.offer,
          ),
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    if (body.action === "portal")
      return Response.json(
        { url: await billingPortal(storeId) },
        { headers: { "Cache-Control": "no-store" } },
      );
    if (body.action === "refresh") await refreshBilling(storeId);
    else if (body.action === "cancel-checkout")
      await cancelBillingCheckout(storeId);
    else throw new HttpError(400, "Choose a valid billing action.");
    return Response.json(
      { ok: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}
