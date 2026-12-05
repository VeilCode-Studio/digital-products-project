import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { absolute, indexable } from "@/lib/seo";
import { platformHost } from "@/lib/sitemap-entries";

// Production lists its sitemap and keeps crawlers out of the workspace, APIs and order pages, but lets
// them fetch product and storefront photos: Google's product listings need the images. A custom domain
// gets the same rules and its own sitemap. Previews stay crawlable so Google sees their noindex.
// Every other deployment asks not to be crawled at all.
export const dynamic = "force-dynamic";

/** Public images served from /api, which crawlers may fetch even though the rest of /api is closed. */
const IMAGES = ["/api/site-media", "/api/products/*/cover", "/api/site-icon/"];
const PRIVATE = ["/api/", "/order", "/*/order", "/thank-you", "/cancel", "/download-error", "/*/thank-you", "/*/cancel", "/*?preview=", "/*&preview="];

export default async function robots(): Promise<MetadataRoute.Robots> {
  if (!indexable()) return { rules: { userAgent: "*", disallow: "/" } };
  let host: string | null = null;
  try {
    host = (await headers()).get("host");
  } catch {
    host = null;
  }
  if (host && !platformHost(host)) {
    const origin = `https://${host.split(":")[0].toLowerCase()}`;
    return { rules: { userAgent: "*", allow: ["/", ...IMAGES], disallow: PRIVATE }, sitemap: `${origin}/sitemap.xml` };
  }
  return {
    rules: { userAgent: "*", allow: ["/", ...IMAGES], disallow: ["/admin", "/oauth", ...PRIVATE] },
    sitemap: absolute("/sitemap.xml"),
  };
}
