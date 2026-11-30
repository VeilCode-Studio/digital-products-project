import { requireWorkspace } from "@/lib/workspace";
import { apiError, sameOrigin, jsonObject, HttpError } from "@/lib/http";
import { saveStoreSite, manageStoreSite } from "@/lib/store-sites";
export const runtime = "nodejs";
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId, ownerId } = await requireWorkspace();
    const body = await jsonObject(req, 250000);
    if (!["save", "publish", "delete", "unpublish"].includes(String(body.action)))
      throw new HttpError(400, "Choose save or publish.");
    return Response.json(await (body.action==='delete'||body.action==='unpublish'?manageStoreSite(storeId,ownerId,body):saveStoreSite(storeId, ownerId, body)), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return apiError(error);
  }
}
