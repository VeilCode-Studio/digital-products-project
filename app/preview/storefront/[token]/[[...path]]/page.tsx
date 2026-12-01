import { getStore } from "@/lib/catalog";
import { legalDocument, LEGAL_KINDS, LEGAL_UPDATED, type LegalKind } from "@/lib/site-legal";
import { notFound } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { resolveStorefrontPreview } from "@/lib/storefront-previews";
import { assistantSitePreview } from "@/lib/mcp/storefronts";
import { SiteFrame, SiteHome, SiteShop } from "@/components/catalog/site-view";
import { SiteContentPage, SiteLegalPage } from "@/components/catalog/site-pages";
import { StoreCartProvider } from "@/components/catalog/store-cart";
import { siteVariables } from "@/lib/store-site";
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
}: {
  params: Promise<{ token: string; path?: string[] }>;
}) {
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
  const legal = legalKind ? legalDocument(legalKind, support, data.site.name) : null;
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
        demo
      >
      <SiteFrame
        site={site}
        base={base}
        preview
        browsePreview
        mediaUrls={data.imageUrls}
      >
        {legal && legalKind ? (
          <SiteLegalPage
            site={site}
            kind={legalKind}
            doc={legal}
            base={base}
            support={support}
            updated={new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(new Date(LEGAL_UPDATED))}
          />
        ) : page ? (
          <SiteContentPage
            site={site}
            page={page}
            products={products}
            base={base}
            preview
            mediaUrls={data.imageUrls}
          />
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
          />
        )}
      </SiteFrame>
      </StoreCartProvider>
      </div>
    </div>
  );
}
