import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { COMPLETE_THEMES } from "@/lib/complete-themes";
import { themePreview, themePreviewBase } from "@/lib/theme-preview";
import { siteVariables } from "@/lib/store-site";
import { legalDocument, LEGAL_KINDS, LEGAL_UPDATED, type LegalKind } from "@/lib/site-legal";
import { SiteFrame, SiteHome, SiteShop } from "@/components/catalog/site-view";
import { SiteContentPage, SiteLegalPage } from "@/components/catalog/site-pages";
import { StoreCartProvider } from "@/components/catalog/store-cart";
import { ThemeProductPage } from "@/components/catalog/theme-product";
import { storeFontVariables } from "@/app/s/[slug]/fonts";
import "@/components/catalog/catalog-site.css";

/** Placeholder: an installed theme uses the workspace's own support email. */
const SAMPLE_EMAIL = "support@example.com";

type Params = { params: Promise<{ id: string; path?: string[] }> };

export const dynamicParams = false;
/** Every page of every theme: home, shop, collections, products, the starter pages and the policies. */
export async function generateStaticParams() {
  const all: { id: string; path: string[] }[] = [];
  for (const theme of COMPLETE_THEMES) {
    const preview = await themePreview(theme.id);
    if (!preview) continue;
    const paths = [
      [],
      ["shop"],
      ...preview.site.collections.map((c) => ["collections", c.slug]),
      ...preview.site.pages.map((p) => ["pages", p.slug]),
      ...preview.products.map((p) => ["s", p.slug]),
      ...LEGAL_KINDS.map((kind) => [kind]),
    ];
    all.push(...paths.map((path) => ({ id: theme.id, path })));
  }
  return all;
}
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const preview = await themePreview((await params).id);
  return { title: preview ? `${preview.theme.name} theme preview` : "Theme preview", robots: { index: false, follow: false } };
}

/** A complete theme with its own photos and sample products, before it's installed: every page can be browsed. */
export default async function ThemePreview({ params }: Params) {
  const { id, path = [] } = await params;
  const preview = await themePreview(id);
  if (!preview) notFound();
  const { theme, site, products, mediaUrls } = preview;
  const base = themePreviewBase(theme.id);

  const [first, second] = path;
  const legalKind = path.length === 1 && LEGAL_KINDS.includes(first as LegalKind) ? (first as LegalKind) : null;
  const collection = first === "collections" ? site.collections.find((c) => c.slug === second) : undefined;
  const page = first === "pages" ? site.pages.find((p) => p.slug === second) : undefined;
  const product = first === "s" ? products.find((p) => p.slug === second) : undefined;
  const sample = product && theme.products.find((p) => p.key === product.slug);
  const known = !path.length || legalKind || (path.length === 1 && first === "shop") || (path.length === 2 && (collection || page || sample));
  if (!known) notFound();

  let content: React.ReactNode;
  if (legalKind) {
    content = (
      <SiteLegalPage
        site={site}
        kind={legalKind}
        doc={legalDocument(legalKind, SAMPLE_EMAIL, site.name)}
        base={base}
        support={SAMPLE_EMAIL}
        updated={new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(new Date(LEGAL_UPDATED))}
      />
    );
  } else if (page) {
    content = <SiteContentPage site={site} page={page} products={products} base={base} preview mediaUrls={mediaUrls} />;
  } else if (product && sample) {
    content = <ThemeProductPage product={product} sample={sample} storeName={site.name} base={base} />;
  } else if (first === "shop" || collection) {
    content = <SiteShop site={site} products={products} collection={collection?.slug} base={base} preview />;
  } else {
    content = <SiteHome site={site} products={products} base={base} preview mediaUrls={mediaUrls} />;
  }

  return (
    <div className={`public-storefront-preview ${storeFontVariables}`}>
      <aside className="storefront-preview-banner" role="note">
        <strong>{theme.name} theme preview</strong>
        <span>Sample photos and products. Browse every page and try the bag; install it from Templates to make it yours.</span>
        <Link href="/admin/templates">
          <ArrowLeft size={14} aria-hidden="true" /> Back to templates
        </Link>
      </aside>
      <div className="catalog-root" style={siteVariables(site.look) as React.CSSProperties}>
        <StoreCartProvider storeId={`theme-${theme.id}`} base={base} products={products} demo>
          <SiteFrame site={site} base={base} products={products} preview browsePreview mediaUrls={mediaUrls}>
            {content}
          </SiteFrame>
        </StoreCartProvider>
      </div>
    </div>
  );
}
