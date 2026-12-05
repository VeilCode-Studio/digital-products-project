import { notFound } from "next/navigation";
import { siteBaseForRequest } from "@/lib/site-domains";
import {
  requestedPublishedSite,
  requestSiteProducts as siteProducts,
} from "@/lib/storefront-request";
import { SiteShop } from "@/components/catalog/site-view";
import { STORE_UUID } from "@/lib/storefront-paths";
import { storefrontMetadata } from "@/lib/storefront-seo";
export const dynamic = "force-dynamic";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ storeId: string }>;
}) {
  const { storeId } = await params;
  const site = STORE_UUID.test(storeId)
    ? await requestedPublishedSite(storeId)
    : null;
  if (!site) return { title: "Shop" };
  return storefrontMetadata(storeId, site, {
    path: "/shop",
    title: site.mode === "catalog" ? "Shop all products" : "Shop",
    description: `Shop every product from ${site.name}. ${site.description}`,
  });
}
export default async function Shop({
  params,
}: {
  params: Promise<{ storeId: string }>;
}) {
  const { storeId } = await params;
  if (!STORE_UUID.test(storeId)) notFound();
  const site = await requestedPublishedSite(storeId);
  if (!site) notFound();
  const base = await siteBaseForRequest(storeId);
  return (
    <SiteShop
      site={site}
      base={base}
      products={await siteProducts(storeId, true, base)}
    />
  );
}
