import { requireWorkspace } from "@/lib/workspace";
import { sameOrigin, apiError, HttpError, jsonObject } from "@/lib/http";
import { accountDelivery, confirmDelivery, deliveryAnswer, prepareCorrections } from "@/lib/delivery-check";
import { getSupabase } from "@/lib/supabase";
import { parseShippingSettings } from "@/lib/shipping-countries";

export const runtime = "nodejs";

/** Saves where the workspace delivers and who pays (lib/shipping-countries.ts). */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    // Only the known countries and two yes/no choices are kept, whatever was sent.
    const body = await jsonObject(req, 250_000), settings = parseShippingSettings(body);
    // Held back once: typed delivery prices on products following this setting that it would contradict.
    const correct = await prepareCorrections(storeId, await confirmDelivery(deliveryAnswer(body.deliveryText), () => accountDelivery(storeId, settings)));
    const { error } = await getSupabase().from("stores").update({ shipping_settings: settings }).eq("id", storeId);
    if (error) throw new HttpError(503, "Could not save your shipping countries. Please try again.");
    return Response.json({ settings, ...(await correct()) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
