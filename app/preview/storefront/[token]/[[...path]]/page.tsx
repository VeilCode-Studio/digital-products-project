import { getStore } from "@/lib/catalog";
import { legalDocument, LEGAL_KINDS, type LegalKind } from "@/lib/site-legal";
import { notFound } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { resolveStorefrontPreview } from "@/lib/storefront-previews";
import { assistantSitePreview } from "@/lib/mcp/storefronts";
import { SiteFrame, SiteHome, SiteShop } from "@/components/catalog/site-view";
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
  const legal = legalKind
    ? legalDocument(
        legalKind,
        (await getStore(grant.store_id)).support_email,
        data.site.name,
      )
    : null;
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
        <span>This store is not live. Checkout is disabled.</span>
        <small>
          Link expires{" "}
          {new Date(grant.expires_at).toLocaleDateString("en-GB", {
            timeZone: "UTC",
          })}
        </small>
      </aside>
      <SiteFrame
        site={site}
        base={base}
        preview
        browsePreview
        mediaUrls={data.imageUrls}
      >
        {legal ? (
          <main className="catalog-page-copy">
            <h1>{legal.title}</h1>
            <p>{legal.intro}</p>
            {legal.sections.map((section) => (
              <section key={section.heading}>
                <h2>{section.heading}</h2>
                {section.paragraphs.map((text, i) => (
                  <p key={i}>{text}</p>
                ))}
              </section>
            ))}
          </main>
        ) : page ? (
          <main className="catalog-page-copy">
            <h1>{page.title}</h1>
            <p>{page.body}</p>
          </main>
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
              <strong>
                {product.price == null
                  ? "Price not set"
                  : new Intl.NumberFormat("en", {
                      style: "currency",
                      currency: product.currency,
                    }).format(product.price / 100)}
              </strong>
              {product.description && <p>{product.description}</p>}
              <p>Checkout is disabled in this draft preview.</p>
            </div>
          </main>
        ) : path[0] === "shop" || collection ? (
          <SiteShop
            site={site}
            products={products}
            collection={collection?.slug}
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
    </div>
  );
}
