import { requireWorkspace } from "@/lib/workspace";
import { apiError, jsonObject, sameOrigin } from "@/lib/http";
import { deliveryAnswer } from "@/lib/delivery-check";
import { decideSuggestion } from "@/lib/change-suggestions";

export const runtime = "nodejs";
export const maxDuration = 60;

/** The merchant approves or declines what an assistant suggested for a live product. Signed-in owners only. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    const body = await jsonObject(req, 250_000);
    return Response.json({ ok: true, ...(await decideSuggestion(storeId, body.id, body.decision, null, body.acknowledged, deliveryAnswer(body.deliveryText))) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
