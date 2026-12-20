import { requireWorkspace } from "@/lib/workspace";
import { apiError } from "@/lib/http";
import { searchWorkspace } from "@/lib/global-search";
import { cleanQuery } from "@/lib/global-search-shared";

export const runtime = "nodejs";

/** Workspace search (the Ctrl+K palette): records from the signed-in owner's own workspace only. */
export async function GET(req: Request) {
  try {
    const { storeId } = await requireWorkspace();
    const q = cleanQuery(new URL(req.url).searchParams.get("q"));
    return Response.json({ q, hits: await searchWorkspace(storeId, q) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
