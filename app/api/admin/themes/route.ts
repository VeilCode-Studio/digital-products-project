import { requireWorkspace } from "@/lib/workspace";
import { apiError, jsonObject, sameOrigin } from "@/lib/http";
import { installTheme } from "@/lib/theme-install";

export const runtime = "nodejs";
// Copying a theme's photos and creating its products takes a little while.
export const maxDuration = 60;

/** Complete themes (/admin/templates): install one as a new draft storefront. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId, user } = await requireWorkspace();
    const body = await jsonObject(req, 1_000);
    const installed = await installTheme(storeId, user.id, body.theme);
    return Response.json({ ok: true, ...installed }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
