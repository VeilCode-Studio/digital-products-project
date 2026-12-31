import { getSharedDigitalProduct, getStore } from "@/lib/catalog";
import type { CatalogProduct } from "@/lib/catalog.types";
import { getStorefront } from "@/lib/storefront";
import { pickRelated } from "@/lib/related-picks";
import { formatMoney } from "@/lib/store-config";
import { heroOf, PhysicalProductView, wantsRelated } from "@/components/storefront/physical-product-view";
import { DigitalProductView, type RelatedTileData } from "@/components/site/digital-product-view";
import { LEGAL_KINDS, type LegalKind } from "@/lib/site-legal";
import { storefrontLegalDocument, storefrontLegalTitles } from "@/lib/storefront-legal";
import { storefrontGoods } from "@/lib/storefront-legal-data";
import { notFound } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { resolveStorefrontPreview } from "@/lib/storefront-previews";
import { assistantSitePreview } from "@/lib/mcp/storefronts";
import { SiteFrame, SiteHome, SiteShop } from "@/components/catalog/site-view";
import { SiteContentPage, SiteLegalPage } from "@/components/catalog/site-pages";
import { shopQuery } from "@/lib/product-search";
import { StoreCartProvider } from "@/components/catalog/store-cart";
import { productsForSite, siteVariables, type SiteCollection, type SiteProduct } from "@/lib/store-site";
import { PreviewBuyBox } from "@/components/catalog/product-extras";
import { storeFontVariables } from "@/app/s/[slug]/fonts";
import "@/components/catalog/catalog-site.css";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Private storefront preview",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
export default async function SharedStorefrontPreview({
  params,
  searchParams,
}: {
  params: Promise<{ token: string; path?: string[] }>;
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const query = shopQuery((await searchParams).q);
  const { token, path = [] } = await params,
    grant = await resolveStorefrontPreview(token);
  if (!grant) notFound();
  const data = await assistantSitePreview(
      grant.store_id,
      "draft",
      grant.storefront_id,
    ),
    base = `/preview/storefront/${token}`;
  const products = data.products.map((p) => ({
    ...p,
    href: `${base}/${p.kind === "physical" ? "s" : "p"}/${p.slug}`,
  }));
  const legalKind =
    path.length === 1 && LEGAL_KINDS.includes(path[0] as LegalKind)
      ? (path[0] as LegalKind)
      : null;
  const support = legalKind ? (await getStore(grant.store_id)).support_email : "";
  const goods = legalKind ? await storefrontGoods(grant.store_id, { ...data.site, id: grant.storefront_id ?? data.site.id }, false) : null;
  const legal = legalKind && goods ? storefrontLegalDocument(legalKind, { store: data.site.name, support, goods }) : null;
  const site = data.site,
    collection =
      path[0] === "collections"
        ? site.collections.find((c) => c.slug === path[1])
        : undefined,
    page =
      path[0] === "pages"
        ? site.pages.find((p) => p.slug === path[1])
        : undefined,
    product = ["s", "p"].includes(path[0])
      ? products.find(
          (p) =>
            p.slug === path[1] &&
            (p.kind === "physical" ? "s" : "p") === path[0],
        )
      : undefined;
  // Product pages are the real ones shoppers will get, with the bag as a demo and checkout off.
  const visible = productsForSite(site, products);
  let productView: React.ReactNode = null;
  if (product?.kind === "physical") {
    const store = await getStorefront(
      product.slug,
      { sharedStorefrontId: grant.storefront_id ?? undefined },
      grant.store_id,
    ).catch(() => null);
    if (store && heroOf(store) && store.variants.length)
      productView = await PhysicalProductView({
        store,
        sharedPreview: true,
        related: wantsRelated(store) ? { products: visible, collections: site.collections } : null,
      });
  } else if (product && grant.storefront_id) {
    const row = await getSharedDigitalProduct(grant.store_id, grant.storefront_id, product.slug).catch(() => null);
    if (row)
      productView = await DigitalProductView({
        product: row,
        sharedPreview: true,
        sharedCover: product.image,
        privacyHref: `${base}/privacy`,
        related: previewDigitalRelated(row, visible, site.collections),
      });
  }
  if (
    path.length &&
    !legal &&
    !(path.length === 1 && path[0] === "shop") &&
    !(path.length === 2 && (collection || page || product))
  )
    notFound();
  return (
    <div className={`public-storefront-preview ${storeFontVariables}`}>
      <aside className="storefront-preview-banner" role="note">
        <strong>Draft preview</strong>
        <span>This store is not live. The bag works; checkout is off.</span>
        <small>
          Link expires{" "}
          {new Date(grant.expires_at).toLocaleDateString("en-GB", {
            timeZone: "UTC",
          })}
        </small>
      </aside>
      <div className="catalog-root" style={siteVariables(site.look) as React.CSSProperties}>
      <StoreCartProvider
        storeId={grant.store_id}
        storefrontId={grant.storefront_id ?? undefined}
        base={base}
        products={products}
        offer={site.bagOffer}
        freeShipping={site.freeShipping}
        demo
      >
      <SiteFrame
        site={site}
        base={base}
        products={products}
        preview
        browsePreview
        mediaUrls={data.imageUrls}
      >
        {legal && legalKind && goods ? (
          <SiteLegalPage
            site={site}
            kind={legalKind}
            doc={legal}
            base={base}
            support={support}
            updated={new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(new Date(legal.updatedAt))}
            titles={storefrontLegalTitles(goods)}
          />
        ) : page ? (
          <SiteContentPage
            site={site}
            page={page}
            reviews={data.reviews}
            products={products}
            base={base}
            preview
            mediaUrls={data.imageUrls}
          />
        ) : productView ? (
          productView
        ) : product ? (
          <main className="catalog-preview-product">
            <Link href={`${base}/shop`}>← All products</Link>
            {product.image && (
              <Image
                src={product.image}
                alt={product.name}
                width={700}
                height={800}
                unoptimized
              />
            )}
            <div>
              <span className="catalog-eyebrow">{site.name}</span>
              <h1>{product.name}</h1>
              <p>{product.tagline}</p>
              <PreviewBuyBox product={product} />
              {product.description && <p>{product.description}</p>}
            </div>
          </main>
        ) : path[0] === "shop" || collection ? (
          <SiteShop
            key={query}
            initialQuery={query}
            site={site}
            products={products}
            collection={collection?.slug}
            base={base}
            preview
          />
        ) : (
          <SiteHome
            site={site}
            products={products}
            base={base}
            preview
            mediaUrls={data.imageUrls}
            reviews={data.reviews}
          />
        )}
      </SiteFrame>
      </StoreCartProvider>
      </div>
    </div>
  );
}

/** Suggestions under a digital product in the preview: the owner's picks, or the same collection's products. */
function previewDigitalRelated(
  product: CatalogProduct,
  visible: SiteProduct[],
  collections: SiteCollection[],
): RelatedTileData[] {
  const candidates = visible.filter((entry) => entry.kind === "digital" && entry.price !== null);
  const picks = product.related_ids ?? [];
  const chosen = picks.length
    ? pickRelated(product.id, candidates, { source: "picked", productIds: picks, count: picks.length })
    : pickRelated(product.id, candidates, { source: "auto", productIds: [], count: 4 }, collections);
  return chosen.map((entry) => ({
    id: entry.id,
    name: entry.name,
    tagline: entry.tagline,
    href: entry.href,
    image: entry.image,
    price: entry.price === null ? null : formatMoney(entry.price, entry.currency),
  }));
}
