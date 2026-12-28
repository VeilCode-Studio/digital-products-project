import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { storeChecklists } from "@/lib/checklist";
import { PLATFORM_TICKS } from "@/lib/checklist-shared";
import { importOldTicks, setPlatformTick, setTick } from "@/lib/checklist-ticks";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import { STORE_ID } from "@/lib/store-config";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };

/** The one checklist, for one of the workspace's stores or all of them. */
export async function GET(req: Request) {
  try {
    const { storeId } = await requireWorkspace();
    const lists = await storeChecklists(storeId), wanted = new URL(req.url).searchParams.get("store");
    if (!wanted) return Response.json({ checklists: lists }, { headers });
    const checklist = lists.find((list) => list.id === wanted);
    if (!checklist) throw new HttpError(404, "That store no longer exists.");
    return Response.json({ checklist }, { headers });
  } catch (error) { return apiError(error); }
}

export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId, ownerId } = await requireWorkspace();
    const body = await jsonObject(req, 4_000);
    if (body.action === "tick") await setTick(storeId, ownerId, { scope: body.store, item: body.item, on: body.on });
    else if (body.action === "platform" || body.action === "import") {
      const owner = await requirePlatformAdmin();
      if (body.action === "import") return Response.json({ imported: await importOldTicks(STORE_ID, owner.id, body.ticks) }, { headers });
      const item = PLATFORM_TICKS.find((id) => id === body.item);
      if (!item || typeof body.on !== "boolean") throw new HttpError(400, "Choose something to tick.");
      await setPlatformTick(STORE_ID, owner.id, item, body.on);
    } else throw new HttpError(400, "Unknown action.");
    return Response.json({ ok: true }, { headers });
  } catch (error) { return apiError(error); }
}
