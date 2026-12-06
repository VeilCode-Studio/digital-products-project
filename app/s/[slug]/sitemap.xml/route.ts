import { indexable } from "@/lib/seo";
import { STORE_ID } from "@/lib/store-config";
import { STORE_UUID } from "@/lib/storefront-paths";
import { sitemapXml, standaloneSitemap } from "@/lib/sitemap-entries";

// A single-product store's own sitemap at /s/<slug>/sitemap.xml (and /shops/<id>/s/<slug>/…), for
// owners who add the store's address to Google Search Console. Custom domains use /sitemap.xml.
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; storeId?: string }> }) {
  const { slug, storeId = STORE_ID } = await params;
  const notFound = () => new Response("Sitemap not found", { status: 404 });
  if (!STORE_UUID.test(storeId) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return notFound();
  const entries = await standaloneSitemap(storeId, slug);
  if (!entries) return notFound();
  // Only production is in search (app/robots.ts); other deployments list nothing.
  return new Response(sitemapXml(indexable() ? entries : []), {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=0, s-maxage=3600" },
  });
}
