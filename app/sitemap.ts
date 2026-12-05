import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { indexable } from "@/lib/seo";
import { domainSitemap, platformHost, platformSitemap } from "@/lib/sitemap-entries";

// Every public page Google should know about, for the address being asked: the platform lists the main
// workspace and every storefront or standalone store without its own domain; a custom domain lists its
// own store (lib/sitemap-entries.ts). Previews publish an empty sitemap (they're never indexed).
export const dynamic = "force-dynamic";

async function requestHost() {
  try {
    return (await headers()).get("host");
  } catch {
    return null;
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!indexable()) return [];
  const host = await requestHost();
  try {
    if (!platformHost(host)) return (await domainSitemap(host!)) ?? [];
    return await platformSitemap();
  } catch {
    return [];
  }
}
