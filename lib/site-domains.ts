import "server-only";
import { headers } from "next/headers";
import { getSupabase } from "./supabase";
import { publishedSite } from "./store-sites";
import { normalizeDomain } from "./domain-rules";
import { getEnv } from "./env";
import { HttpError } from "./http";
export async function siteDomain(host: string) {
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
  const site = await publishedSite(data.store_id);
  return site ? { storeId: data.store_id, site } : null;
}
export async function primarySiteDomain(storeId: string) {
  if (process.env.CUSTOM_DOMAINS_ENABLED !== "true") return null;
  const { data, error } = await getSupabase()
    .from("store_domains")
    .select("hostname")
    .eq("store_id", storeId)
    .is("product_id", null)
    .eq("status", "active")
    .maybeSingle();
  if (error || !data?.hostname) return null;
  return (await publishedSite(storeId)) ? data.hostname : null;
}
export async function publicSiteUrl(storeId: string) {
  const hostname = await primarySiteDomain(storeId);
  return hostname
    ? `https://${hostname}`
    : new URL(`/shops/${storeId}`, getEnv().APP_URL).href;
}
export async function siteBaseForRequest(storeId: string) {
  const host = (await headers()).get("host")?.split(":")[0];
  return host && (await siteDomain(host))?.storeId === storeId
    ? ""
    : `/shops/${storeId}`;
}
