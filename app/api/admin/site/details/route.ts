import { requireWorkspace } from "@/lib/workspace";
import { apiError, jsonObject, sameOrigin } from "@/lib/http";
import { confirmDelivery, deliveryAnswer, detailsDelivery, prepareCorrections } from "@/lib/delivery-check";
import { loadStoreDetails, saveStoreDetails } from "@/lib/storefront-details";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };

/** A storefront's details, entered once: who sells, returns, processing time and who pays delivery. */
export async function GET(req: Request) {
  try {
    const { storeId } = await requireWorkspace();
    return Response.json(await loadStoreDetails(storeId, new URL(req.url).searchParams.get("storefront")), { headers });
  } catch (error) { return apiError(error); }
}

export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    const body = await jsonObject(req, 250_000);
    // Held back once: typed delivery prices on products following these details that the new price contradicts.
    const correct = await prepareCorrections(storeId, await confirmDelivery(deliveryAnswer(body.deliveryText), () => detailsDelivery(storeId, body)));
    const saved = await saveStoreDetails(storeId, body), texts = await correct();
    // Read again, so the list of wording that doesn't match is the corrected one.
    return Response.json({ ...saved, ...(body.deliveryText ? await loadStoreDetails(storeId, saved.storefrontId) : {}), ...texts }, { headers });
  } catch (error) { return apiError(error); }
}
