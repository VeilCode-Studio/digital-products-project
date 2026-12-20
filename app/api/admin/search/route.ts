import { requireRecoveryWorkspace } from "@/lib/workspace";
import { apiError } from "@/lib/http";
import { searchWorkspace } from "@/lib/global-search";
import { cleanQuery } from "@/lib/global-search-shared";

export const runtime = "nodejs";

/** Workspace search (the Ctrl+K palette): the signed-in owner's own workspace only. It only reads, so it skips the billing gate: a workspace whose trial ended can still find its own things. */
export async function GET(req: Request) {
  try {
    const started = performance.now();
    const { storeId } = await requireRecoveryWorkspace();
    const authed = performance.now();
    const q = cleanQuery(new URL(req.url).searchParams.get("q"));
    const hits = await searchWorkspace(storeId, q);
    const done = performance.now();
    return Response.json({ q, hits }, { headers: {
      "Cache-Control": "no-store",
      "Server-Timing": `auth;dur=${Math.round(authed - started)}, search;dur=${Math.round(done - authed)}`,
    } });
  } catch (error) { return apiError(error); }
}
