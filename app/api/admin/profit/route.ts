import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { goalFacts } from "@/lib/profit-check";
import { codeCheck, commissionCheck, freeShippingCheck } from "@/lib/profit-questions";

export const runtime = "nodejs";

/** What each product would leave with a code, a commission or a free-shipping amount, while the owner is still choosing it. Saves nothing. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    const body = await jsonObject(req, 200_000);
    // Costs and prices alone, for a screen that works out the amounts itself.
    if (body.kind === "free-shipping-facts") return Response.json({ ok: true, facts: await goalFacts(storeId) }, { headers: { "Cache-Control": "no-store" } });
    const check = body.kind === "code" ? codeCheck : body.kind === "commission" ? commissionCheck : body.kind === "free-shipping" ? freeShippingCheck : null;
    if (!check) throw new HttpError(400, "Choose what to check.");
    // `offer` keeps the code's own "kind" (percent or amount) apart from the question's.
    const profit = await check(body.kind === "code" ? (body.offer ?? {}) as Record<string, unknown> : body, storeId);
    return Response.json({ ok: true, profit }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
