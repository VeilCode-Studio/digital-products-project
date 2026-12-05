import { getEnv } from "@/lib/env";
import { indexable } from "@/lib/seo";
import { STORE_UUID } from "@/lib/storefront-paths";
import { requestedStorefrontId } from "@/lib/storefront-request";
import { sitemapXml, storefrontSitemap } from "@/lib/sitemap-entries";

// A storefront's own sitemap at /sites/<id>/sitemap.xml (proxy.ts rewrites it here), for owners who
// add their store's address to Google Search Console. Custom domains use /sitemap.xml (app/sitemap.ts).
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const storefrontId = await requestedStorefrontId();
  const notFound = () => new Response("Sitemap not found", { status: 404 });
  if (!STORE_UUID.test(storeId) || !storefrontId) return notFound();
  // Only production is in search (app/robots.ts); other deployments list nothing.
  const entries = indexable()
    ? await storefrontSitemap(storeId, storefrontId, new URL(`/sites/${storefrontId}`, getEnv().APP_URL).toString())
    : [];
  if (!entries) return notFound();
  return new Response(sitemapXml(entries), {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=0, s-maxage=3600" },
  });
}
