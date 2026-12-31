import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { createStore, duplicateStore, saveStore, saveStorePreview, deleteStoreProduct } from "@/lib/manage-stores";
import { confirmDelivery, correctedBody, deliveryAnswer, editorDelivery, prepareCorrections } from "@/lib/delivery-check";
import { confirmProfit, pageGoalCheck } from "@/lib/profit-check";
import { uncostedInEditor } from "@/lib/uncosted";

export const runtime = "nodejs";
export const maxDuration = 30;

/** A full store save (page, variants, shipping and policies) fits well inside this. */
const MAX_BODY = 512_000;

export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    let body = await jsonObject(req, MAX_BODY);
    // Held back once: typed delivery prices that this delivery setting contradicts, here or on products sharing it.
    const saving = body.action === "save", sent = body;
    const corrections = saving ? await confirmDelivery(deliveryAnswer(body.deliveryText), () => editorDelivery(storeId, sent)) : [];
    body = correctedBody(body, corrections);
    const correctOthers = await prepareCorrections(storeId, corrections, body.id);
    // Held back once: a new free-shipping amount that could lose money, or a first publish with a cost not known.
    if (saving && body.status === "published") await confirmProfit(body.acknowledged, () => pageGoalCheck(storeId, body), () => uncostedInEditor(storeId, body));
    const result = body.action === "create" ? await createStore(body, storeId)
      : body.action === "save" ? await saveStore(body, storeId)
      : body.action === "duplicate" ? await duplicateStore(body, storeId)
      : body.action === "delete" ? await deleteStoreProduct(body, storeId)
      : body.action === "preview" ? await saveStorePreview(body, storeId)
      : (() => { throw new HttpError(400, "Unknown action."); })();
    return Response.json({ ok: true, ...result, ...(await correctOthers()) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
