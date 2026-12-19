import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { requireApp } from "@/lib/workspace-apps";
import { deletePopup, duplicatePopup, listPopups, savePopup, setPopupStatus } from "@/lib/popups";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };

/** Pop-ups (/admin/popups): save a draft, go live or pause, duplicate or delete. Needs the Pop-ups app. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    await requireApp(storeId, "popups");
    const body = await jsonObject(req, 24_000);
    let result: object;
    switch (body.action) {
      case "save": result = await savePopup(body, storeId); break;
      case "status": result = { popup: await setPopupStatus(body.id, body.status, storeId) }; break;
      case "duplicate": result = await duplicatePopup(body.id, storeId); break;
      case "delete": await deletePopup(body.id, storeId); result = {}; break;
      default: throw new HttpError(400, "Unknown action.");
    }
    return Response.json({ ok: true, ...result, popups: await listPopups(storeId) }, { headers });
  } catch (error) { return apiError(error); }
}
