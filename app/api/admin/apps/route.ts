import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { installApp, uninstallApp } from "@/lib/workspace-apps";

export const runtime = "nodejs";

/** Apps (/admin/apps): install or remove an optional feature for this workspace. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId, user } = await requireWorkspace();
    const body = await jsonObject(req, 1_000);
    let app: string;
    switch (body.action) {
      case "install": app = await installApp(storeId, user.id, body.app); break;
      case "remove": app = await uninstallApp(storeId, body.app); break;
      default: throw new HttpError(400, "Unknown action.");
    }
    return Response.json({ ok: true, app }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
