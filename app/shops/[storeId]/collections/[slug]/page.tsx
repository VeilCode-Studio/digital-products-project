import { notFound } from "next/navigation";
import { siteBaseForRequest } from "@/lib/site-domains";
import { publishedSite, siteProducts } from "@/lib/store-sites";
import { SiteShop } from "@/components/catalog/site-view";
import { STORE_UUID } from "@/lib/storefront-paths";
export const dynamic = "force-dynamic";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ storeId: string; slug: string }>;
}) {
  const { storeId, slug } = await params;
  const site = STORE_UUID.test(storeId) ? await publishedSite(storeId) : null;
  const c = site?.collections.find((c) => c.slug === slug);
  return {
    title: c ? `${c.name} — ${site?.name}` : "Collection",
    description: c?.description,
  };
}
export default async function Collection({
  params,
}: {
  params: Promise<{ storeId: string; slug: string }>;
}) {
  const { storeId, slug } = await params;
  if (!STORE_UUID.test(storeId)) notFound();
  const site = await publishedSite(storeId);
  if (!site || !site.collections.some((c) => c.slug === slug)) notFound();
  return (
    <SiteShop
      site={site}
      products={await siteProducts(
        storeId,
        true,
        await siteBaseForRequest(storeId),
      )}
      collection={slug}
    />
  );
}
