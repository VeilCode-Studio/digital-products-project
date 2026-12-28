import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { getSupabase } from "./supabase";
import { publishedSite, resolveStorefront } from "./storefronts";
import { normalizeDomain } from "./domain-rules";
import { getEnv } from "./env";
import { HttpError } from "./http";
import { requestedStorefrontId } from "./storefront-request";
import { featureEnabled } from "./platform-features";
/** The storefront a working domain belongs to. Its role says whether shoppers stay here or are sent on (lib/domain-redirect.ts). */
export async function siteDomain(host: string) {
  if (!(await featureEnabled("storefronts"))) return null;
  if (process.env.CUSTOM_DOMAINS_ENABLED !== "true") return null;
  const hostname = normalizeDomain(host);
  if (!hostname) return null;
  const { data, error } = await getSupabase()
    .from("store_domains")
    .select("*")
    .eq("hostname", hostname)
    .is("product_id", null)
    .eq("status", "active")
    .maybeSingle();
  if (error)
    throw new HttpError(503, "Store domains are temporarily unavailable.");
  if (!data) return null;
  // The address of a deleted storefront stays with the workspace, but has nothing to show.
  const record = await resolveStorefront(
    data.store_id,
    data.storefront_id ?? undefined,
  ).catch((error) => {
    if (error instanceof HttpError && error.status === 404) return null;
    throw error;
  });
  if (!record) return null;
  const site = await publishedSite(data.store_id, record.id);
  return site
    ? { storeId: data.store_id, storefrontId: record.id, site, role: data.role ?? "primary" }
    : null;
}
export async function primarySiteDomain(
  storeId: string,
  storefrontId?: string,
) {
  if (process.env.CUSTOM_DOMAINS_ENABLED !== "true") return null;
  const row = await resolveStorefront(storeId, storefrontId);
  if (!row) return null;
  const { data, error } = await getSupabase()
    .from("store_domains")
    .select("hostname")
    .eq("store_id", storeId)
    .eq("storefront_id", row.id)
    .eq("role", "primary")
    .eq("status", "active")
    .maybeSingle();
  return !error && data?.hostname && row.site_published ? data.hostname : null;
}
export const publicSiteUrl = cache(async function publicSiteUrl(storeId: string, storefrontId?: string) {
  const row = await resolveStorefront(storeId, storefrontId);
  const host = row && (await primarySiteDomain(storeId, row.id));
  return host
    ? `https://${host}`
    : new URL(row ? `/sites/${row.id}` : `/shops/${storeId}`, getEnv().APP_URL)
        .href;
});
export const siteBaseForRequest = cache(async function siteBaseForRequest(storeId: string) {
  const row = await resolveStorefront(storeId, await requestedStorefrontId());
  const host = (await headers()).get("host")?.split(":")[0];
  return row && host && host !== new URL(getEnv().APP_URL).hostname && (await siteDomain(host))?.storefrontId === row.id
    ? ""
    : row
      ? `/sites/${row.id}`
      : `/shops/${storeId}`;
});
