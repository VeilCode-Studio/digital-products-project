import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { answerMarketing, submitReview, withdrawReview } from "@/lib/reviews";

export const runtime = "nodejs";

/** A buyer's review, from the link in their review request email: send it, change the marketing answer, or withdraw it. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const body = await jsonObject(req, 12_000), { action = "submit" } = body;
    const act = action === "submit" ? submitReview : action === "marketing" ? answerMarketing : action === "withdraw" ? withdrawReview : null;
    if (!act) throw new HttpError(400, "Unknown action.");
    return Response.json(await act(body), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
