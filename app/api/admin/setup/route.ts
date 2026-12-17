import { requireWorkspace } from "@/lib/workspace";
import { sameOrigin, jsonObject, apiError, HttpError } from "@/lib/http";
import { getSupabase } from "@/lib/supabase";
import { merchantSetup } from "@/lib/merchant-setup";
import { requireFeature } from "@/lib/platform-features";

export const runtime = "nodejs";
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId, ownerId } = await requireWorkspace();
    const body = await jsonObject(req, 2000);
    let update: {
      site_mode?: "spotlight" | "catalog";
      onboarding_kind?: "digital" | "physical";
      onboarding_completed_at: string | null;
    };
    if (body.action === "mode") {
      await requireFeature("storefronts");
      if (body.mode !== "spotlight" && body.mode !== "catalog")
        throw new HttpError(400, "Choose a single-product or multi-product store.");
      update = { site_mode: body.mode, onboarding_completed_at: null };
    } else if (body.action === "kind") {
      if (body.kind !== "digital" && body.kind !== "physical")
        throw new HttpError(400, "Choose digital or physical products.");
      update = { onboarding_kind: body.kind, onboarding_completed_at: null };
    } else if (body.action === "complete") {
      const setup = await merchantSetup(storeId, undefined, true);
      if (!setup.ready)
        throw new HttpError(
          409,
          "Complete the store, product and payment steps before finishing setup.",
        );
      update = { onboarding_completed_at: new Date().toISOString() };
    } else throw new HttpError(400, "Choose a valid setup action.");
    const { data, error } = await getSupabase()
      .from("stores")
      .update(update)
      .eq("id", storeId)
      .eq("owner_user_id", ownerId)
      .select("id")
      .maybeSingle();
    if (error || !data)
      throw new HttpError(
        503,
        "Setup progress could not be saved. Please try again.",
      );
    return Response.json(
      { ok: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}
