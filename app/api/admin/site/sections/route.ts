import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, sameOrigin } from "@/lib/http";
import { requireFeature } from "@/lib/platform-features";
import { deleteSavedSection, listSavedSections, saveSection } from "@/lib/saved-sections";
export const runtime = "nodejs";

// The workspace's saved homepage blocks (lib/saved-sections.ts).
const noStore = { headers: { "Cache-Control": "no-store" } };

export async function GET() {
  try {
    const { storeId } = await requireWorkspace();
    await requireFeature("storefronts");
    return Response.json({ sections: await listSavedSections(storeId) }, noStore);
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    await requireFeature("storefronts");
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) throw new HttpError(400, "Invalid request.");
    return Response.json({ saved: await saveSection(storeId, body) }, noStore);
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    return Response.json(await deleteSavedSection(storeId, new URL(req.url).searchParams.get("id")), noStore);
  } catch (error) {
    return apiError(error);
  }
}
