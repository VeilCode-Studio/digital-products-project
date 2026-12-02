import "server-only";
import { cache } from "react";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { APPS, APP_KEYS, isAppKey, type AppKey } from "./apps";

// Which apps (lib/apps.ts) a workspace has installed. A row in workspace_apps means installed;
// removing an app deletes the row and leaves the app's own data alone.

export type WorkspaceApp = { store_id: string; app_key: string; installed_at: string; installed_by: string | null };

/** The apps a workspace has installed, once per request. Throws when they can't be read. */
export const installedApps = cache(async (storeId: string): Promise<AppKey[]> => {
  const { data, error } = await getSupabase().from("workspace_apps").select("app_key").eq("store_id", storeId);
  if (error) throw new HttpError(503, "Your apps couldn't be loaded. Please try again.");
  const keys = new Set((data ?? []).map((row) => row.app_key));
  return APP_KEYS.filter((key) => keys.has(key));
});

/**
 * For storefronts and other shopper-facing pages: if installs can't be read, show the store without
 * optional apps rather than failing the page.
 */
export async function shopperApps(storeId: string): Promise<AppKey[]> {
  try {
    return await installedApps(storeId);
  } catch (error) {
    console.error("Apps unavailable for a storefront", error instanceof Error ? error.message.slice(0, 200) : "");
    return [];
  }
}

export async function appInstalled(storeId: string, key: AppKey) {
  return (await installedApps(storeId)).includes(key);
}

/** Rejects owner actions for an app the workspace hasn't installed. */
export async function requireApp(storeId: string, key: AppKey) {
  if (!(await appInstalled(storeId, key)))
    throw new HttpError(409, `Install the ${APPS[key].name} app from Apps first.`);
}

export async function installApp(storeId: string, ownerId: string, key: unknown) {
  if (!isAppKey(key)) throw new HttpError(400, "Choose an app to install.");
  const { error } = await getSupabase()
    .from("workspace_apps")
    .upsert({ store_id: storeId, app_key: key, installed_by: ownerId }, { onConflict: "store_id,app_key", ignoreDuplicates: true });
  if (error) throw new HttpError(503, "The app couldn't be installed. Please try again.");
  return key;
}

export async function uninstallApp(storeId: string, key: unknown) {
  if (!isAppKey(key)) throw new HttpError(400, "Choose an app to remove.");
  const { error } = await getSupabase().from("workspace_apps").delete().eq("store_id", storeId).eq("app_key", key);
  if (error) throw new HttpError(503, "The app couldn't be removed. Please try again.");
  return key;
}
