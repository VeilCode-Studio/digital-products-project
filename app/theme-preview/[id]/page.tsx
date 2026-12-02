import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { COMPLETE_THEMES } from "@/lib/complete-themes";
import { themePreview } from "@/lib/theme-preview";
import { siteVariables } from "@/lib/store-site";
import { SiteFrame, SiteHome } from "@/components/catalog/site-view";
import { StoreCartProvider } from "@/components/catalog/store-cart";
import { storeFontVariables } from "@/app/s/[slug]/fonts";
import "@/components/catalog/catalog-site.css";

export const dynamicParams = false;
export const generateStaticParams = () => COMPLETE_THEMES.map((theme) => ({ id: theme.id }));
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const preview = await themePreview((await params).id);
  return { title: preview ? `${preview.theme.name} theme preview` : "Theme preview", robots: { index: false, follow: false } };
}

/** A complete theme's homepage with its own photos and sample products, before it's installed. */
export default async function ThemePreview({ params }: { params: Promise<{ id: string }> }) {
  const preview = await themePreview((await params).id);
  if (!preview) notFound();
  const { theme, site, products, mediaUrls } = preview;
  return (
    <div className={`public-storefront-preview ${storeFontVariables}`}>
      <aside className="storefront-preview-banner" role="note">
        <strong>{theme.name} theme preview</strong>
        <span>Sample photos and products. Install it from Templates to make it yours.</span>
        <Link href="/admin/templates">
          <ArrowLeft size={14} aria-hidden="true" /> Back to templates
        </Link>
      </aside>
      <div className="catalog-root" style={siteVariables(site.look) as React.CSSProperties}>
        <StoreCartProvider storeId={`theme-${theme.id}`} base="#" products={products} demo>
          <SiteFrame site={site} base="#" preview mediaUrls={mediaUrls}>
            <SiteHome site={site} products={products} base="#" preview mediaUrls={mediaUrls} />
          </SiteFrame>
        </StoreCartProvider>
      </div>
    </div>
  );
}
