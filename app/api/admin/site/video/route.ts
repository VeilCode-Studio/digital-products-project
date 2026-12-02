import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, sameOrigin } from "@/lib/http";
import { confirmSiteVideo, prepareSiteVideo } from "@/lib/site-media";
export const runtime = "nodejs";

// A storefront video upload in two steps: "prepare" returns a one-time URL the browser uploads to,
// and "confirm" checks the file that arrived (lib/site-media.ts).
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) throw new HttpError(400, "Invalid request.");
    const result =
      body.action === "prepare"
        ? await prepareSiteVideo(storeId, body)
        : body.action === "confirm"
          ? await confirmSiteVideo(storeId, body.path)
          : null;
    if (!result) throw new HttpError(400, "Invalid request.");
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error);
  }
}
