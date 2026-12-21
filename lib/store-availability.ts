import "server-only";
import { getSupabase } from "./supabase";
import { getOwnerId } from "./auth";
import { STORE_ID } from "./store-config";
import { billingConfig } from "./billing-access";
import { workspaceAccess } from "./workspace-access";

const TTL = 30_000;
const cache = new Map<string, { online: boolean; at: number }>();

/**
 * Whether a store's public pages (storefront, product pages, custom domains) are open. A workspace whose trial
 * or subscription has ended goes offline; paid-order downloads and the owner's dashboard are unaffected.
 * The platform owner's own stores never go offline, and a billing lookup that fails never takes a store down.
 */
export async function storeOnline(storeId: string) {
  if (storeId === STORE_ID) return true;
  const hit = cache.get(storeId);
  if (hit && Date.now() - hit.at < TTL) return hit.online;
  let online = true;
  try {
    const { data } = await getSupabase().from("stores").select("owner_user_id,suspended_at").eq("id", storeId).maybeSingle();
    if (data?.suspended_at) online = false;
    else if (data && data.owner_user_id !== getOwnerId() && (await billingConfig()).enabled) online = (await workspaceAccess(storeId)).allowed;
  } catch { online = true; }
  if (cache.size > 500) cache.clear();
  cache.set(storeId, { online, at: Date.now() });
  return online;
}
