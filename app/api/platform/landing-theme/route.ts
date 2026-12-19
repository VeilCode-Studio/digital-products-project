import { setLandingTheme } from "@/lib/landing-theme";
import { apiError, jsonObject, sameOrigin } from "@/lib/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const body = await jsonObject(req, 500);
    return Response.json({ theme: await setLandingTheme(body.theme) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) { return apiError(e); }
}
