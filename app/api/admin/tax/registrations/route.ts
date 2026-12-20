import { requireWorkspace } from "@/lib/workspace";
import { apiError, jsonObject, sameOrigin } from "@/lib/http";
import { addRegistration, endRegistration } from "@/lib/tax-setup";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };

/** Sales tax: add a place the merchant is registered in (Stripe charges tax only there). */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    await addRegistration(storeId, await jsonObject(req, 2_000));
    return Response.json({ ok: true }, { headers });
  } catch (error) { return apiError(error); }
}

/** Sales tax: stop collecting in a place from now on. */
export async function DELETE(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    await endRegistration(storeId, new URL(req.url).searchParams.get("id"));
    return Response.json({ ok: true }, { headers });
  } catch (error) { return apiError(error); }
}
