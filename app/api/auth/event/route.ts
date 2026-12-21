import { sameOrigin, jsonObject, apiError, HttpError } from "@/lib/http";
import { onboardingEnabled } from "@/lib/onboarding-mode";
import { recordSignupEvent, visitorId } from "@/lib/signup-events";

export const runtime = "nodejs";
/** The signup page saying it was opened. Every later step is counted on the server. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const visitor = visitorId((await jsonObject(req, 500)).visitor);
    if (!onboardingEnabled() || !visitor) throw new HttpError(400, "Nothing to record.");
    await recordSignupEvent("started", { visitor });
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
