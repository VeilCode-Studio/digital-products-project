import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { setReviewStatus } from "@/lib/reviews";
import { usableReviews } from "@/lib/review-marketing";

export const runtime = "nodejs";

/** The reviews this workspace may use in its blocks, pop-ups and emails (components/review-picker.tsx). */
export async function GET() {
  try {
    const { storeId } = await requireWorkspace();
    return Response.json({ reviews: await usableReviews(storeId) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}

/** Reviews (/admin/reviews): approve, hide or put back a review. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    const body = await jsonObject(req, 2_000);
    if (body.action !== "status") throw new HttpError(400, "Unknown action.");
    return Response.json({ ok: true, review: await setReviewStatus(body, storeId) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
