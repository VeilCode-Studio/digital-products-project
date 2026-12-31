import { bagSeriesOn } from "@/lib/bag-follow-up";
import { enforceRateLimit } from "@/lib/rate-limit";
import { apiError } from "@/lib/http";

export const runtime = "nodejs";

/** Whether the bag may offer the shop's emails (lib/bag-follow-up.ts). Asked once, when the bag is opened. */
export async function GET(req: Request) {
  try {
    await enforceRateLimit(req, "bag-offer");
    const params = new URL(req.url).searchParams;
    return Response.json({ emails: await bagSeriesOn(params.get("store"), params.get("storefront")) }, { headers: { "Cache-Control": "public, max-age=60" } });
  } catch (error) { return apiError(error); }
}
