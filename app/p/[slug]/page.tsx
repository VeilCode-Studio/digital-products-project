import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getDigitalPage, getStore, listProducts } from "@/lib/catalog";
import { relatedProducts } from "@/lib/related-products";
import { pickRelated } from "@/lib/related-picks";
import type { CatalogProduct } from "@/lib/catalog.types";
import { formatMoney, STORE_ID } from "@/lib/store-config";
import { coverSrc } from "@/components/site/chrome";
import { DigitalProductView, type RelatedTileData } from "@/components/site/digital-product-view";
import { publicProductUrl } from "@/lib/domains";
import { getEnv } from "@/lib/env";
import { productPath } from "@/lib/storefront-paths";
import { requestedPublishedSite } from "@/lib/storefront-request";
import { shopperApps } from "@/lib/workspace-apps";
import type { SeoSettings } from "@/lib/seo-settings";
import type { AppKey } from "@/lib/apps";

export const dynamic = "force-dynamic";

type Params = {
  params: Promise<{ slug: string; storeId?: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// Shared by generateMetadata and the page so a request loads the product once.
const loadProduct = cache((slug: string, preview: boolean, storeId: string) =>
  getDigitalPage(slug, preview, storeId),
);
async function load({ params, searchParams }: Params) {
  const [{ slug, storeId = STORE_ID }, query] = await Promise.all([
    params,
    searchParams,
  ]);
  return {
    product: await loadProduct(slug, query.preview === "1", storeId),
    query,
  };
}

export async function generateMetadata(props: Params): Promise<Metadata> {
  const { product } = await load(props);
  if (!product) return { title: "Product not found" };
  const canonical = await publicProductUrl(product);
  const [store, apps] = await Promise.all([
    getStore(product.store_id),
    shopperApps(product.store_id).catch((): AppKey[] => []),
  ]);
  // The owner's own search settings apply while the workspace has the Search & SEO app.
  const seo = apps.includes("seo")
    ? ((product.page as { seo?: SeoSettings } | null)?.seo ?? undefined)
    : undefined;
  const description = seo?.description || product.tagline || undefined;
  return {
    title: seo?.title ? { absolute: seo.title } : product.name,
    description,
    alternates: { canonical },
    openGraph: {
      siteName: store.name,
      title: seo?.title || product.name,
      description,
      url: canonical,
      images:
        product.cover_path && product.status === "published"
          ? [{ url: coverSrc(product), alt: `${product.name} cover` }]
          : undefined,
    },
    ...(product.status !== "published"
      ? { robots: { index: false, follow: false } }
      : seo?.hidden
        ? { robots: { index: false, follow: true } }
        : {}),
  };
}

export default async function ProductPage(props: Params) {
  const { product, query } = await load(props);
  const draft = product?.status !== "published";
  if (!product || (!draft && product.price_amount === null)) notFound();
  // Called directly so the page arrives fully rendered (a nested async component would stream instead).
  return await DigitalProductView({
    product,
    cancelled: query.checkout === "cancelled",
    related: await liveRelated(product),
  });
}

/**
 * The owner's picks, in order. A storefront product without picks suggests products from the same
 * collection, then the rest of the storefront's digital catalog.
 */
async function liveRelated(product: CatalogProduct): Promise<RelatedTileData[]> {
  const products = await listProducts(
    true,
    "digital",
    product.store_id,
    product.storefront_id ?? undefined,
  );
  let chosen = relatedProducts(product, products);
  if (!chosen.length && !product.related_ids?.length && product.storefront_id) {
    const site = await requestedPublishedSite(product.store_id).catch(() => null);
    if (site?.id === product.storefront_id)
      chosen = pickRelated(
        product.id,
        products.filter((entry) => entry.price_amount !== null),
        { source: "auto", productIds: [], count: 4 },
        site.collections,
      );
  }
  const origin = getEnv().APP_URL;
  return chosen.map((entry) => ({
    id: entry.id,
    name: entry.name,
    tagline: entry.tagline,
    href: productPath(entry),
    image: entry.cover_path ? new URL(coverSrc(entry), origin).toString() : null,
    price: entry.price_amount === null ? null : formatMoney(entry.price_amount, entry.currency),
  }));
}
