import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { deleteCampaign, saveCampaign, sendCampaign, sendTestCampaign } from "@/lib/campaigns";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Email campaigns (/admin/campaigns): save or delete a draft, email a test to the owner, or send it. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId, user } = await requireWorkspace();
    const body = await jsonObject(req, 20_000);
    let result: unknown = {};
    switch (body.action) {
      case "save": result = { campaign: await saveCampaign(body, storeId) }; break;
      case "delete": await deleteCampaign(body.id, storeId); break;
      case "test": await sendTestCampaign(body.id, user.email, storeId); break;
      case "send": result = await sendCampaign(body.id, storeId); break;
      default: throw new HttpError(400, "Unknown action.");
    }
    return Response.json({ ok: true, ...(result as object) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
