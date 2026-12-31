import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { requireApp } from "@/lib/workspace-apps";
import { createAffiliate, recordAffiliatePayout, setAffiliateActive } from "@/lib/affiliates";
import { confirmProfit } from "@/lib/profit-check";
import { commissionCheck, savedCommissionCheck } from "@/lib/profit-questions";

export const runtime = "nodejs";

/** Affiliates (/admin/affiliates): add a creator, pause or resume their link, or record a payout. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    await requireApp(storeId, "affiliates");
    const body = await jsonObject(req, 4_000);
    let result: unknown = {};
    switch (body.action) {
      case "create":
        await confirmProfit(body.acknowledged, () => commissionCheck(body, storeId));
        result = { affiliate: await createAffiliate(body, storeId) }; break;
      case "active":
        if (body.active === true) await confirmProfit(body.acknowledged, () => savedCommissionCheck(body.id, storeId));
        await setAffiliateActive(body.id, body.active, storeId); break;
      case "payout": result = await recordAffiliatePayout(body.id, storeId); break;
      default: throw new HttpError(400, "Unknown action.");
    }
    return Response.json({ ok: true, ...(result as object) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
