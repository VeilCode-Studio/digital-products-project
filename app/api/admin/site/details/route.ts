import { requireWorkspace } from "@/lib/workspace";
import { apiError, jsonObject, sameOrigin } from "@/lib/http";
import { loadStoreDetails, saveStoreDetails } from "@/lib/storefront-details";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };

/** A storefront's details, entered once: who sells, returns, processing time and who pays delivery. */
export async function GET(req: Request) {
  try {
    const { storeId } = await requireWorkspace();
    return Response.json(await loadStoreDetails(storeId, new URL(req.url).searchParams.get("storefront")), { headers });
  } catch (error) { return apiError(error); }
}

export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    return Response.json(await saveStoreDetails(storeId, await jsonObject(req, 60_000)), { headers });
  } catch (error) { return apiError(error); }
}
