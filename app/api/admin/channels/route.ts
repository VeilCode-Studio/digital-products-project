import { requireWorkspace } from "@/lib/workspace";
import { apiError, jsonObject, sameOrigin } from "@/lib/http";
import { enforceScopedRateLimit } from "@/lib/rate-limit";
import { channelAction } from "@/lib/channels";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Channels (/admin/channels): connect one of the workspace's own websites to Search Console or Pinterest. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    const body = await jsonObject(req, 4_000);
    await enforceScopedRateLimit("google-merchant", storeId);
    return Response.json({ ok: true, ...(await channelAction(storeId, body)) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
