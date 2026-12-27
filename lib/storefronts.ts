import "server-only";
import { randomUUID } from "node:crypto";
import { cache } from "react";
import { getSupabase } from "./supabase";
import { getStore, listProducts } from "./catalog";
import { HttpError } from "./http";
import {
  parseStoreSite,
  starterSite,
  SiteError,
  type SiteSection,
  type StoreSite,
  type StoreMode,
} from "./store-site";
import { pageSections } from "./page-sections";
import { siteProducts } from "./site-products";
import { paymentContext } from "./payment-connections";
import { publishStorefrontProducts, type HeldProduct } from "./storefront-publish";
import { STORE_UUID } from "./storefront-paths";
import type { StorefrontRecord } from "./storefront-record.types";
import { requireFeature, featureEnabled } from "./platform-features";
import { withApps } from "./apps";
import { installedApps, shopperApps } from "./workspace-apps";

export async function listStorefronts(storeId: string) {
  if (!(await featureEnabled("storefronts"))) return [];
  const { data, error } = await getSupabase()
    .from("storefronts")
    .select("*")
    .eq("store_id", storeId)
    .is("deleted_at", null)
    .order("created_at");
  if (error) throw new HttpError(503, "Your storefronts could not be loaded.");
  return data ?? [];
}
export const getStorefrontRecord = cache(
  async (storeId: string, id: string) => {
    await requireFeature("storefronts");
    if (!STORE_UUID.test(id)) throw new HttpError(404, "Storefront not found.");
    const { data, error } = await getSupabase()
      .from("storefronts")
      .select("*")
      .eq("store_id", storeId)
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) throw new HttpError(503, "Your storefront could not be loaded.");
    return data;
  },
);
export async function resolveStorefront(
  storeId: string,
  id?: string,
  requireChoice = false,
): Promise<StorefrontRecord | null> {
  if (id) {
    const f = await getStorefrontRecord(storeId, id);
    if (!f) throw new HttpError(404, "Storefront not found.");
    return f;
  }
  const rows = await listStorefronts(storeId);
  if (requireChoice && rows.length > 1)
    throw new HttpError(
      409,
      "Choose a storefront_id from list_storefronts before continuing.",
    );
  return rows.find((r) => r.is_primary) ?? rows[0] ?? null;
}
export async function createStorefront(
  storeId: string,
  ownerId: string,
  input: { name: string; mode: StoreMode; brief?: string; description?: string; seed?: number },
) {
  await requireFeature("storefronts");
  const store = await getStore(storeId);
  if (store.owner_user_id !== ownerId)
    throw new HttpError(403, "Workspace access denied.");
  const id = randomUUID();
  let site: StoreSite;
  try {
    const starter = starterSite(
        input.name,
        input.mode,
        input.brief ?? "",
        input.seed ?? 0,
    );
    const description = input.description ?? "";
    site = parseStoreSite({
      ...starter,
      description,
      sections: starter.sections.map((section) =>
        section.type === "hero" ? { ...section, text: description } : section),
      id,
    });
  } catch (e) {
    if (e instanceof SiteError) throw new HttpError(400, e.message);
    throw e;
  }
  const rows = await listStorefronts(storeId);
  const { data, error } = await getSupabase()
    .from("storefronts")
    .insert({
      id,
      store_id: storeId,
      is_primary: rows.length === 0,
      site_draft: site,
    })
    .select("*")
    .single();
  if (error || !data)
    throw new HttpError(
      error?.code === "23505" ? 409 : 503,
      "This storefront could not be created. Please try again.",
    );
  return {
    id,
    revision: data.revision,
    site,
    editorUrl: `/admin/site/${id}`,
    publicPath: `/sites/${id}`,
  };
}
export async function loadSiteEditor(storeId: string, storefrontId?: string, includeWorkspaceCatalog = false) {
  await requireFeature("storefronts");
  const [store, row, all, apps] = await Promise.all([
    getStore(storeId),
    resolveStorefront(storeId, storefrontId, true),
    siteProducts(storeId, false),
    installedApps(storeId),
  ]);
  const site = row
    ? parseStoreSite(
        row.site_draft ??
          row.site_published ?? {
            ...starterSite(
              store.name,
              store.site_mode ?? "catalog",
              store.bio || store.tagline,
            ),
            id: row.id,
          },
      )
    : starterSite(
        store.name,
        store.site_mode ?? "catalog",
        store.bio || store.tagline,
      );
  return {
    site,
    storefrontId: row?.id ?? null,
    products: includeWorkspaceCatalog ? all : all.filter((p) => !p.storefrontId || p.storefrontId === row?.id),
    revision: row?.revision ?? 0,
    /** Installed apps (lib/apps.ts): the studio shows their settings and previews them. */
    apps,
    published: !!row?.site_published,
    publishedAt: row?.published_at ?? null,
  };
}
export const publishedSite = cache(async function publishedSite(
  storeId: string,
  storefrontId?: string,
): Promise<StoreSite | null> {
  if (!(await featureEnabled("storefronts"))) return null;
  const row = await resolveStorefront(storeId, storefrontId).catch((e) => {
    if (e instanceof HttpError && e.status === 404) return null;
    throw e;
  });
  if (!row?.site_published) return null;
  let site: StoreSite;
  try {
    site = parseStoreSite(row.site_published);
  } catch {
    return null;
  }
  return withApps(site, await shopperApps(storeId));
});
const sectionMedia = (sections: SiteSection[]) =>
  sections.flatMap((s) => [s.imagePath, s.videoPath, ...(s.items ?? []).map((item) => item.imagePath)]);
/** Every photo shoppers may load from this workspace's published storefronts: logos, heroes, blocks and collections. */
export function siteImagePaths(site: StoreSite) {
  return [
    site.logoPath,
    site.faviconPath,
    site.heroImagePath,
    ...[site.sections, ...site.pages.map((page) => pageSections(page) ?? [])].flatMap((sections) => sectionMedia(sections.filter((s) => s.enabled))),
    ...site.collections.map((c) => c.imagePath),
  ].filter((path): path is string => !!path);
}
export async function publishedSiteImage(storeId: string, path: string) {
  for (const row of await listStorefronts(storeId)) {
    if (!row.site_published) continue;
    try {
      if (siteImagePaths(parseStoreSite(row.site_published)).includes(path)) return true;
    } catch {
      // A storefront that no longer parses shows nothing.
    }
  }
  return false;
}
export async function saveStoreSite(
  storeId: string,
  ownerId: string,
  body: Record<string, unknown>,
) {
  await requireFeature("storefronts");
  if ((await getStore(storeId)).owner_user_id !== ownerId)
    throw new HttpError(403, "Workspace access denied.");
  let site: StoreSite;
  try {
    site = parseStoreSite(body.site);
  } catch (e) {
    if (e instanceof SiteError) throw new HttpError(400, e.message);
    throw e;
  }
  if (!Number.isSafeInteger(body.revision) || Number(body.revision) < 0)
    throw new HttpError(400, "Reload your storefront before saving.");
  const requestedId =
    typeof body.storefrontId === "string" ? body.storefrontId : site.id;
  let row = await resolveStorefront(storeId, requestedId, true);
  if (!row) {
    if (body.revision !== 0)
      throw new HttpError(409, "This storefront no longer exists.");
    const created = await createStorefront(storeId, ownerId, {
      name: site.name,
      mode: site.mode,
    });
    row = await getStorefrontRecord(storeId, created.id);
  }
  if (!row) throw new HttpError(404, "Storefront not found.");
  site = { ...site, id: row.id };
  if (
    [
      site.logoPath,
      site.faviconPath,
      site.heroImagePath,
      ...sectionMedia([site.sections, ...site.pages.map((page) => page.sections ?? [])].flat()),
      ...site.collections.map((collection) => collection.imagePath),
    ].some(
      (p) => p && !p.startsWith(`${storeId}/site/`),
    )
  )
    throw new HttpError(400, "Choose images uploaded to this workspace only.");
  const products = await listProducts(false, undefined, storeId),
    selected = products.filter((p) => site.productIds.includes(p.id));
  const requested = [
    ...site.featuredIds,
    ...site.collections.flatMap((c) => c.productIds),
    ...(site.heroProductId ? [site.heroProductId] : []),
  ];
  if (requested.some((id) => !site.productIds.includes(id)))
    throw new HttpError(
      400,
      "Featured and collection products must belong to this storefront catalog.",
    );
  if (
    selected.length !== site.productIds.length ||
    selected.some((p) => p.storefront_id && p.storefront_id !== row.id)
  )
    throw new HttpError(
      400,
      "Choose available products from this storefront or your standalone catalog only.",
    );
  const publish = body.action === "publish";
  if(publish)await (await import('./billing-access')).requireGrowAccess(storeId);
  let held: HeldProduct[] = [];
  if (publish) {
    if (!selected.length)
      throw new HttpError(
        409,
        "Add at least one product to this storefront before opening it.",
      );
    if (site.mode === "spotlight" && !site.heroProductId)
      throw new HttpError(409, "Choose the product for your single-product store.");
    if (!site.sections.some((s) => s.type === "products" && s.enabled))
      throw new HttpError(
        409,
        "Keep a products section visible so customers can shop.",
      );
    await paymentContext(storeId);
    // Storefront products go on sale with the storefront: no separate Publish for each one.
    const drafts = selected.filter((p) => p.status !== "published");
    const outcome = drafts.length
      ? await publishStorefrontProducts(storeId, row.id, drafts)
      : { published: [], held: [] };
    held = outcome.held;
    const live = new Set([
      ...selected.filter((p) => p.status === "published").map((p) => p.id),
      ...outcome.published,
    ]);
    const why = (id: string) => held.find((h) => h.id === id);
    if (!live.size)
      throw new HttpError(
        409,
        held.length === 1
          ? `${held[0].name} isn't ready to sell yet: ${held[0].reason}`
          : `None of this storefront's products are ready to sell yet.`,
        { held },
      );
    if (site.heroProductId && !live.has(site.heroProductId))
      throw new HttpError(
        409,
        `Your hero product isn't ready to sell yet${why(site.heroProductId) ? `: ${why(site.heroProductId)!.reason}` : "."}`,
        { held },
      );
    if (
      site.featuredIds.length &&
      !site.featuredIds.some((id) => live.has(id))
    )
      throw new HttpError(
        409,
        "None of your homepage's featured products are ready to sell yet. Feature one that is.",
        { held },
      );
  }
  const result = await getSupabase().rpc("save_storefront", {
    p_store_id: storeId,
    p_owner_id: ownerId,
    p_id: row.id,
    p_revision: Number(body.revision),
    p_site: site,
    p_publish: publish,
  });
  if (result.error)
    throw new HttpError(
      result.error.code === "PT409"
        ? 409
        : result.error.code === "PT403"
          ? 403
          : 503,
      result.error.code === "PT409"
        ? "This storefront or its products changed. Reload before saving."
        : "Your storefront could not be saved.",
    );
  return {
    id: row.id,
    revision: result.data,
    publishedAt: publish ? new Date().toISOString() : row.published_at,
    ...(publish ? { held } : {}),
  };
}
export async function manageStoreSite(
  storeId: string,
  ownerId: string,
  body: Record<string, unknown>,
) {
  await requireFeature("storefronts");

  if (
    !["delete", "unpublish"].includes(String(body.action)) ||
    !Number.isSafeInteger(body.revision)
  )
    throw new HttpError(400, "Reload your storefront before continuing.");
  const row = await resolveStorefront(
      storeId,
      typeof body.storefrontId === "string" ? body.storefrontId : undefined,
      true,
    ),
    store = await getStore(storeId);
  if (store.owner_user_id !== ownerId)
    throw new HttpError(403, "Workspace access denied.");
  const site = row?.site_draft ?? row?.site_published;
  if (!row || !site) throw new HttpError(404, "Storefront not found.");
  if (site.name !== body.confirm_name)
    throw new HttpError(400, "Type the storefront name to confirm.");
  const { data, error } = await getSupabase()
    .from("storefronts")
    .update({
      site_published: null,
      published_at: null,
      revision: Number(body.revision) + 1,
      ...(body.action === "delete"
        ? { deleted_at: new Date().toISOString() }
        : {}),
    })
    .eq("store_id", storeId)
    .eq("id", row.id)
    .eq("revision", Number(body.revision))
    .is("deleted_at", null)
    .select("revision")
    .maybeSingle();
  if (error) throw new HttpError(503, "The storefront could not be updated.");
  if (!data)
    throw new HttpError(
      409,
      "This storefront changed. Reload before continuing.",
    );
  // Its emails stop with it. If this fails, the sending job still skips a deleted shop.
  if (body.action === "delete") {
    const { error: emails } = await getSupabase().from("email_automations").update({ enabled: false, updated_at: new Date().toISOString() }).eq("store_id", storeId).eq("storefront_id", row.id);
    if (emails) console.error("Could not switch off a deleted storefront's emails", emails.message.slice(0, 160));
  }
  return {
    id: row.id,
    revision: data.revision,
    deleted: body.action === "delete",
    published: false,
  };
}

export async function assertStorefrontProductTarget(
  storeId: string,
  id: unknown,
) {
  if (id != null && id !== "") await requireFeature("storefronts");

  if (id == null || id === "") return null;
  if (typeof id !== "string") throw new HttpError(400, "Choose a storefront.");
  const row = await getStorefrontRecord(storeId, id);
  if (!row || !row.site_draft)
    throw new HttpError(404, "Choose an active storefront draft.");
  return row.id;
}
