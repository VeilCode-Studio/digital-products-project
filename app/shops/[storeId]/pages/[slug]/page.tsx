import { notFound } from "next/navigation";
import {
  requestedPublishedSite,
  requestSiteProducts,
} from "@/lib/storefront-request";
import { siteBaseForRequest } from "@/lib/site-domains";
import { SiteContentPage } from "@/components/catalog/site-pages";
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
  const page = site?.pages.find((p) => p.slug === slug);
  return {
    title: page ? `${page.title} — ${site?.name}` : "Page",
    description: page?.body.slice(0, 160),
  };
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
  return (
    <SiteContentPage
      site={site!}
      page={page}
      base={base}
      products={await requestSiteProducts(storeId, true, base)}
    />
  );
}
