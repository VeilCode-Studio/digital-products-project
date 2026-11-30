import "server-only";
import { randomBytes, createHash } from "node:crypto";
import { getSupabase } from "./supabase";
import { getStore } from "./catalog";
import { getStorefrontRecord } from "./storefronts";
import { HttpError } from "./http";
import { getEnv } from "./env";
import { LEGAL_KINDS } from "./site-legal";
import { requireFeature, featureEnabled } from "./platform-features";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export async function createStorefrontPreview(
  storeId: string,
  ownerId: string,
  id: string,
) {
  await requireFeature("storefronts");
  const [row, store] = await Promise.all([
    getStorefrontRecord(storeId, id),
    getStore(storeId),
  ]);
  if (store.owner_user_id !== ownerId)
    throw new HttpError(403, "Workspace access denied.");
  if (!row?.site_draft)
    throw new HttpError(404, "Save a storefront draft first.");
  const token = randomBytes(32).toString("base64url"),
    expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
  const { data, error } = await getSupabase()
    .from("storefront_preview_links")
    .insert({
      store_id: storeId,
      storefront_id: id,
      token_hash: hash(token),
      expires_at: expiresAt,
    })
    .select("id")
    .single();
  if (error || !data)
    throw new HttpError(503, "Your preview link could not be created.");
  return {
    id: data.id,
    url: `${getEnv().APP_URL}/preview/storefront/${token}`,
    expiresAt,
    checkoutEnabled: false,
  };
}
export async function resolveStorefrontPreview(token: string) {
  if (!(await featureEnabled("storefronts"))) return null;
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const { data, error } = await getSupabase()
    .from("storefront_preview_links")
    .select("*")
    .eq("token_hash", hash(token))
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error) throw new HttpError(503, "Preview temporarily unavailable.");
  if (!data) return null;
  const row = await getStorefrontRecord(data.store_id, data.storefront_id);
  return row?.site_draft ? { ...data, record: row } : null;
}
/** Validate before rendering starts, so missing/expired links send an actual 404. */
export async function storefrontPreviewPathAvailable(
  grant: NonNullable<Awaited<ReturnType<typeof resolveStorefrontPreview>>>,
  path: string[],
) {
  const site = grant.record.site_draft!;
  if (!path.length) return true;
  if (path.length === 1)
    return path[0] === "shop" || LEGAL_KINDS.some((kind) => kind === path[0]);
  if (path.length !== 2) return false;
  if (path[0] === "collections")
    return site.collections.some((c) => c.slug === path[1]);
  if (path[0] === "pages") return site.pages.some((p) => p.slug === path[1]);
  if (!["s", "p"].includes(path[0])) return false;
  const { data, error } = await getSupabase()
    .from("products")
    .select("id")
    .eq("store_id", grant.store_id)
    .eq("storefront_id", grant.storefront_id)
    .eq("slug", path[1])
    .eq("kind", path[0] === "s" ? "physical" : "digital")
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new HttpError(503, "Preview temporarily unavailable.");
  return (
    !!data &&
    site.productIds.includes(data.id) &&
    (site.mode !== "spotlight" || site.heroProductId === data.id)
  );
}
export async function revokeStorefrontPreviews(
  storeId: string,
  ownerId: string,
  id: string,
) {
  if ((await getStore(storeId)).owner_user_id !== ownerId)
    throw new HttpError(403, "Workspace access denied.");
  if (!(await getStorefrontRecord(storeId, id)))
    throw new HttpError(404, "Storefront not found.");
  const { error } = await getSupabase()
    .from("storefront_preview_links")
    .update({ revoked_at: new Date().toISOString() })
    .eq("store_id", storeId)
    .eq("storefront_id", id)
    .is("revoked_at", null);
  if (error) throw new HttpError(503, "Preview links could not be revoked.");
  return { revoked: true };
}
