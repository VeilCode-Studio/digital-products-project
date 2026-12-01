import { notFound } from "next/navigation";
import { siteBaseForRequest } from "@/lib/site-domains";
import {
  requestedPublishedSite,
  requestSiteProducts as siteProducts,
} from "@/lib/storefront-request";
import { SiteShop } from "@/components/catalog/site-view";
import { STORE_UUID } from "@/lib/storefront-paths";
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
  const site = await requestedPublishedSite(storeId);
  if (!site || !site.collections.some((c) => c.slug === slug)) notFound();
  const base = await siteBaseForRequest(storeId);
  return (
    <SiteShop
      site={site}
      base={base}
      products={await siteProducts(storeId, true, base)}
      collection={slug}
    />
  );
}
