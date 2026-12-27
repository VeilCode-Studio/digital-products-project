import { requireWorkspace } from "@/lib/workspace";
import { apiError } from "@/lib/http";
import { googleCategoryPath, searchGoogleCategories } from "@/lib/google-taxonomy";

export const runtime = "nodejs";

/** Google's product categories for the picker: ?q=words searches, ?id=212 names one. */
export async function GET(req: Request) {
  try {
    await requireWorkspace();
    const params = new URL(req.url).searchParams, id = Number(params.get("id"));
    const path = id ? googleCategoryPath(id) : null;
    const categories = id ? (path ? [{ id, path }] : []) : searchGoogleCategories((params.get("q") ?? "").slice(0, 80));
    return Response.json({ categories }, { headers: { "Cache-Control": "private, max-age=3600" } });
  } catch (error) {
    return apiError(error);
  }
}
