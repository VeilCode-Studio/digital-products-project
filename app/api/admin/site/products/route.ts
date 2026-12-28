import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { enforceScopedRateLimit } from "@/lib/rate-limit";
import { addChoices, addCjProduct, addIdea, moveToStorefront } from "@/lib/storefront-add";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Adding products straight to a storefront, from research or from the storefront itself. Drafts only. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    const body = await jsonObject(req, 32_000);
    if (body.action === "choices" || body.action === "add") await enforceScopedRateLimit("supplier-lookup", storeId);
    let result: object;
    switch (body.action) {
      case "choices": result = await addChoices(storeId, body); break;
      case "add": result = await addCjProduct(storeId, body); break;
      case "add-idea": result = await addIdea(storeId, body); break;
      case "move": result = await moveToStorefront(storeId, body); break;
      default: throw new HttpError(400, "Unknown action.");
    }
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
