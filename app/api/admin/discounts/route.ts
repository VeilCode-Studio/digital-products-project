import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { createDiscountCode, setDiscountCodeActive } from "@/lib/discount-codes";
import { confirmProfit } from "@/lib/profit-check";
import { codeCheck, savedCodeCheck } from "@/lib/profit-questions";
import { setThankYouCode } from "@/lib/thank-you-offers";

export const runtime = "nodejs";

/**
 * Discount codes (/admin/discounts): create one, or pause and resume it. Every action needs the owner. A code
 * that could lose money is held back once, with the figures, until the owner chooses to go ahead.
 */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    const body = await jsonObject(req, 4_000);
    let result: unknown;
    switch (body.action) {
      case "create":
        await confirmProfit(body.acknowledged, () => codeCheck(body, storeId));
        result = { code: await createDiscountCode(body, storeId) }; break;
      case "active":
        if (body.active === true) await confirmProfit(body.acknowledged, () => savedCodeCheck(body.id, storeId));
        result = { code: await setDiscountCodeActive(body, storeId) }; break;
      case "thank-you": result = await setThankYouCode(body.id, storeId); break;
      default: throw new HttpError(400, "Unknown action.");
    }
    return Response.json({ ok: true, ...(result as object) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
