import { requireWorkspace } from "@/lib/workspace";
import { sameOrigin, apiError, HttpError, jsonObject } from "@/lib/http";
import { getSupabase } from "@/lib/supabase";
import { storeTaxContext, stripeTaxSetup } from "@/lib/tax";

export const runtime = "nodejs";

/** Turns sales tax at checkout on or off. On needs Stripe Tax active on the store's Stripe account. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    const body = await jsonObject(req);
    if (typeof body.collect !== "boolean") throw new HttpError(400, "Choose whether to collect tax.");
    if (body.collect) {
      const context = await storeTaxContext(storeId);
      if (!context) throw new HttpError(409, "Connect Stripe before collecting tax.");
      if (!(await stripeTaxSetup(context)).ready) throw new HttpError(409, "Turn on Stripe Tax in your Stripe account first, then try again.");
    }
    const { error } = await getSupabase().from("stores").update({ collect_tax: body.collect }).eq("id", storeId);
    if (error) throw new Error("Could not save the tax setting");
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
