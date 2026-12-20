import { requireWorkspace } from "@/lib/workspace";
import { apiError, jsonObject, sameOrigin } from "@/lib/http";
import { saveHeadOffice } from "@/lib/tax-setup";

export const runtime = "nodejs";

/** Sales tax: the business address Stripe Tax needs on the merchant's own Stripe account. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    await saveHeadOffice(storeId, await jsonObject(req, 4_000));
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
