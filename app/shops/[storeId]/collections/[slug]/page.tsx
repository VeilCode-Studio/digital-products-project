import { notFound } from "next/navigation";
import { siteBaseForRequest } from "@/lib/site-domains";
import {
  requestedPublishedSite,
  requestSiteProducts as siteProducts,
} from "@/lib/storefront-request";
import { SiteShop } from "@/components/catalog/site-view";
import { STORE_UUID } from "@/lib/storefront-paths";
import { storefrontMetadata, storefrontUrl } from "@/lib/storefront-seo";
import { breadcrumbLd } from "@/lib/seo";
import { JsonLd } from "@/components/site/json-ld";
export const dynamic = "force-dynamic";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ storeId: string; slug: string }>;
}) {
  const { storeId, slug } = await params;
  const site = STORE_UUID.test(storeId)
    ? await requestedPublishedSite(storeId)
    : null;
  const c = site?.collections.find((c) => c.slug === slug);
  if (!site || !c) return { title: "Collection" };
  return storefrontMetadata(storeId, site, {
    path: `/collections/${c.slug}`,
    title: c.name,
    description: c.description || `Shop the ${c.name} collection from ${site.name}.`,
    image: c.imagePath,
    seo: c.seo,
  });
}
export default async function Collection({
  params,
}: {
  params: Promise<{ storeId: string; slug: string }>;
}) {
  const { storeId, slug } = await params;
  if (!STORE_UUID.test(storeId)) notFound();
  const site = await requestedPublishedSite(storeId);
  if (!site || !site.collections.some((c) => c.slug === slug)) notFound();
  const base = await siteBaseForRequest(storeId);
  const url = await storefrontUrl(storeId);
  const collection = site.collections.find((c) => c.slug === slug)!;
  return (
    <>
      <JsonLd data={breadcrumbLd([{ name: site.name, url }, { name: collection.name, url: `${url}/collections/${collection.slug}` }])} />
      <SiteShop
        site={site}
        base={base}
        products={await siteProducts(storeId, true, base)}
        collection={slug}
      />
    </>
  );
}
