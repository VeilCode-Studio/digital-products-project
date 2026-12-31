import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { createStore, duplicateStore, saveStore, saveStorePreview, deleteStoreProduct } from "@/lib/manage-stores";
import { confirmProfit, pageGoalCheck } from "@/lib/profit-check";

export const runtime = "nodejs";
export const maxDuration = 30;

/** A full store save (page, variants, shipping and policies) fits well inside this. */
const MAX_BODY = 512_000;

export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    const body = await jsonObject(req, MAX_BODY);
    // A new free-shipping amount going live is held back once if it could lose money.
    if (body.action === "save" && body.status === "published") await confirmProfit(body.acknowledged, () => pageGoalCheck(storeId, body));
    const result = body.action === "create" ? await createStore(body, storeId)
      : body.action === "save" ? await saveStore(body, storeId)
      : body.action === "duplicate" ? await duplicateStore(body, storeId)
      : body.action === "delete" ? await deleteStoreProduct(body, storeId)
      : body.action === "preview" ? await saveStorePreview(body, storeId)
      : (() => { throw new HttpError(400, "Unknown action."); })();
    return Response.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
