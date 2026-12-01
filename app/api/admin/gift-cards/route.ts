import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { issueOwnerGiftCard, setGiftCardActive } from "@/lib/gift-cards";

export const runtime = "nodejs";

/** Gift cards (/admin/gift-cards): issue one yourself, or switch a card off and on. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    const body = await jsonObject(req, 4_000);
    let result: unknown = {};
    switch (body.action) {
      case "issue": result = { card: await issueOwnerGiftCard(body, storeId) }; break;
      case "active": await setGiftCardActive(body.id, body.active, storeId); break;
      default: throw new HttpError(400, "Unknown action.");
    }
    return Response.json({ ok: true, ...(result as object) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
