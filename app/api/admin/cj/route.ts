import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { enforceScopedRateLimit } from "@/lib/rate-limit";
import { connectCj, disconnectCj } from "@/lib/cj-connections";

export const runtime = "nodejs";
export const maxDuration = 30;

/** Connects or disconnects the workspace's own CJ account. The key is never sent back. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId, user } = await requireWorkspace();
    const body = await jsonObject(req, 4_000);
    if (body.action === "connect") {
      await enforceScopedRateLimit("supplier-lookup", storeId);
      await connectCj(storeId, user.id, body.key);
    } else if (body.action === "disconnect") await disconnectCj(storeId);
    else throw new HttpError(400, "Unknown action.");
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
