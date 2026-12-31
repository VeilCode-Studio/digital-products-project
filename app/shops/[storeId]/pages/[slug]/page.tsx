import { notFound } from "next/navigation";
import {
  requestedPublishedSite,
  requestSiteProducts,
} from "@/lib/storefront-request";
import { siteBaseForRequest } from "@/lib/site-domains";
import { SiteContentPage } from "@/components/catalog/site-pages";
import { pageSections, pageText } from "@/lib/page-sections";
import { STORE_UUID } from "@/lib/storefront-paths";
import { publicSiteMediaUrls } from "@/lib/site-media";
import { siteReviews } from "@/lib/review-marketing";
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
  const page = site?.pages.find((p) => p.slug === slug);
  if (!site || !page) return { title: "Page" };
  return storefrontMetadata(storeId, site, { path: `/pages/${page.slug}`, title: page.title, description: pageText(page), seo: page.seo });
}
export default async function Content({
  params,
}: {
  params: Promise<{ storeId: string; slug: string }>;
}) {
  const { storeId, slug } = await params;
  if (!STORE_UUID.test(storeId)) notFound();
  const site = await requestedPublishedSite(storeId),
    page = site?.pages.find((p) => p.slug === slug);
  if (!page) notFound();
  const base = await siteBaseForRequest(storeId);
  const url = await storefrontUrl(storeId);
  return (
    <>
    <JsonLd data={breadcrumbLd([{ name: site!.name, url }, { name: page.title, url: `${url}/pages/${page.slug}` }])} />
    <SiteContentPage
      site={site!}
      mediaUrls={publicSiteMediaUrls(site!)}
      page={page}
      base={base}
      products={await requestSiteProducts(storeId, true, base)}
      reviews={await siteReviews(storeId, site!, pageSections(page) ?? [])}
    />
    </>
  );
}
