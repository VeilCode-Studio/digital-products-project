import "server-only";
import { getOwnerId, requireOwner } from "./auth";
import { getDeployment } from "./env";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { clearFeatureCache, platformFeatures } from "./platform-features";
import { featureKey, PLATFORM_FEATURES } from "./platform-feature-definitions";
export const isPlatformAdmin = (id: string) => id === getOwnerId();
export async function requirePlatformAdmin() {
  const user = await requireOwner();
  if (!isPlatformAdmin(user.id))
    throw new HttpError(
      403,
      "Platform controls are restricted to the platform owner.",
    );
  return user;
}
export async function platformControlData() {
  await requirePlatformAdmin();
  const snapshot = await platformFeatures(true);
  const { data, error } = await getSupabase()
    .from("platform_feature_audit")
    .select("*")
    .eq("environment", snapshot.environment)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw new HttpError(503, "Feature history could not be loaded.");
  return { ...snapshot, history: data ?? [] };
}
export async function updatePlatformFeature(body: Record<string, unknown>) {
  const owner = await requirePlatformAdmin(),
    environment = getDeployment().env;
  if (body.environment !== environment)
    throw new HttpError(
      409,
      "This control only changes its current environment. Reload before saving.",
    );
  if (
    !featureKey(body.key) ||
    typeof body.enabled !== "boolean" ||
    !Number.isSafeInteger(body.revision) ||
    Number(body.revision) < 0
  )
    throw new HttpError(
      400,
      "Choose a feature and reload its current settings.",
    );
  if (
    typeof body.reason !== "string" ||
    body.reason.trim().length < 3 ||
    body.reason.length > 300 ||
    /[\u0000-\u001f\u007f]/.test(body.reason)
  )
    throw new HttpError(
      400,
      "Add a short reason for this change (3–300 characters).",
    );
  if (!body.enabled && body.confirm !== "DISABLE")
    throw new HttpError(
      400,
      "Type DISABLE to confirm turning off this feature.",
    );
  const { error } = await getSupabase().rpc("set_platform_feature", {
    p_environment: environment,
    p_key: body.key,
    p_enabled: body.enabled,
    p_revision: Number(body.revision),
    p_actor: owner.id,
    p_reason: body.reason.trim(),
  });
  if (error)
    throw new HttpError(
      error.code === "PT409" ? 409 : 503,
      error.code === "PT409"
        ? "This feature changed in another window. Reload before saving."
        : `Could not update ${PLATFORM_FEATURES[body.key].title}.`,
    );
  clearFeatureCache();
  return platformControlData();
}
