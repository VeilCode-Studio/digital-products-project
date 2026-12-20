import { requireWorkspace } from "@/lib/workspace";
import { apiError, jsonObject, sameOrigin } from "@/lib/http";
import { saveStorefrontPixel } from "@/lib/storefront-pixels";

export const runtime = "nodejs";

/** Ads tracking (/admin/tracking): set or clear a storefront's TikTok or Meta pixel. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    const result = await saveStorefrontPixel(await jsonObject(req, 2_000), storeId);
    return Response.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
