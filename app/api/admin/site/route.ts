import { requireWorkspace } from "@/lib/workspace";
import { uncostedInStorefront } from "@/lib/uncosted";
import { apiError, sameOrigin, jsonObject, HttpError } from "@/lib/http";
import { saveStoreSite, manageStoreSite } from "@/lib/store-sites";
import { createStorefront, resolveStorefront } from "@/lib/storefronts";
import { confirmDelivery, deliveryAnswer, prepareCorrections, storefrontDelivery } from "@/lib/delivery-check";
import { confirmProfit, publishedGoalCheck } from "@/lib/profit-check";
import {
  createStorefrontPreview,
  revokeStorefrontPreviews,
} from "@/lib/storefront-previews";
export const runtime = "nodejs";
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId, ownerId } = await requireWorkspace();
    const body = await jsonObject(req, 250000);
    if (body.action === "create") {
      if (
        typeof body.name !== "string" ||
        !["spotlight", "catalog"].includes(String(body.mode))
      )
        throw new HttpError(400, "Name your storefront and choose its format.");
      return Response.json(
        await createStorefront(storeId, ownerId, {
          name: body.name,
          mode: body.mode as "spotlight" | "catalog",
          brief: typeof body.brief === "string" ? body.brief : "",
        }),
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    if (body.action === "preview" || body.action === "revoke-preview") {
      const row = await resolveStorefront(
        storeId,
        typeof body.storefrontId === "string" ? body.storefrontId : undefined,
        true,
      );
      if (!row) throw new HttpError(404, "Save a storefront first.");
      return Response.json(
        await (body.action === "preview"
          ? createStorefrontPreview(storeId, ownerId, row.id)
          : revokeStorefrontPreviews(storeId, ownerId, row.id)),
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    if (
      !["save", "publish", "delete", "unpublish"].includes(String(body.action))
    )
      throw new HttpError(400, "Choose save or publish.");
    // And typed delivery prices the products' settings contradict.
    const correctText = await prepareCorrections(storeId, body.action === "publish" ? await confirmDelivery(deliveryAnswer(body.deliveryText), () => storefrontDelivery(storeId, body.site)) : []);
    // Held back once: a new free-shipping amount that could lose money, or products going on sale with a cost not known.
    if (body.action === "publish")
      await confirmProfit(body.acknowledged, () => publishedGoalCheck(storeId, typeof body.storefrontId === "string" ? body.storefrontId : undefined, body.site),
        () => uncostedInStorefront(storeId, typeof body.storefrontId === "string" ? body.storefrontId : undefined, body.site));
    return Response.json(
      {
        ...(await (body.action === "delete" || body.action === "unpublish"
          ? manageStoreSite(storeId, ownerId, body)
          : saveStoreSite(storeId, ownerId, body))),
        ...(await correctText()),
      },
      {
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    return apiError(error);
  }
}
