import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { checkShopSender, recordsFound, resumeSender, saveSender, senderView } from "@/lib/email-senders";
import { requirePlatformAdmin } from "@/lib/platform-admin";

export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };

/** A shop's own sending address (/admin/email-sender): save it, check its records, or (platform owner) lift a pause. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    const body = await jsonObject(req, 8000);
    switch (body.action) {
      case "save": case "check": {
        const sender = await (body.action === "save" ? saveSender(body, storeId) : checkShopSender(body.shop, storeId));
        return Response.json({ ok: true, sender: senderView(sender), found: await recordsFound(sender.moving?.records ?? sender.records) }, { headers });
      }
      case "resume":
        await requirePlatformAdmin();
        await resumeSender(body.id);
        return Response.json({ ok: true }, { headers });
      default: throw new HttpError(400, "Unknown action.");
    }
  } catch (error) { return apiError(error); }
}
