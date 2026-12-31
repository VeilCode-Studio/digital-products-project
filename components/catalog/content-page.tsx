import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { productsForSite, siteMediaSrc, type SitePage, type SiteProduct, type StoreSite } from "@/lib/store-site";
import type { PlacedReviews } from "@/lib/review-refs";
import { pageBlocks, pageSections } from "@/lib/page-sections";
import { ProductCard, SiteSections } from "./site-view";

// A storefront's own pages (About and friends), as section blocks or as plain text. Kept apart from the
// policy pages so the studio and the assistant preview can show them in the browser.

export function SiteContentPage({
  site,
  page,
  products: supplied,
  base,
  preview = false,
  mediaUrls = {},
  reviews,
}: {
  site: StoreSite;
  page: SitePage;
  products: SiteProduct[];
  base: string;
  preview?: boolean;
  mediaUrls?: Record<string, string>;
  reviews?: PlacedReviews;
}) {
  const sections = pageSections(page);
  if (sections)
    return (
      <main className="catalog-page">
        {/* Every page needs one main heading; the page's title stands in when no opening block shows one. */}
        {!sections.some((s) => s.enabled && s.type === "hero") && <h1 className="catalog-sr-only">{page.title}</h1>}
        <SiteSections site={site} sections={sections} page products={supplied} base={base} preview={preview} mediaUrls={mediaUrls} reviews={reviews} />
      </main>
    );
  const products = productsForSite(site, supplied);
  const blocks = pageBlocks(page.body);
  const lead = blocks[0]?.type === "p" ? blocks[0].text[0] : null;
  const rest = lead ? blocks.slice(1) : blocks;
  const picks = (site.featuredIds.length
    ? site.featuredIds.flatMap((id) => products.filter((p) => p.id === id))
    : products
  ).slice(0, 4);
  const photo = site.heroImagePath
    ? (mediaUrls[siteMediaSrc(site.heroImagePath)] ?? siteMediaSrc(site.heroImagePath))
    : products.find((p) => p.image)?.image;
  const gallery = products.filter((p) => p.image && p.image !== photo).slice(0, 3);
  return (
    <main className="catalog-page">
      <section className={`catalog-page-hero ${photo ? "has-photo" : ""}`}>
        <div className="catalog-page-hero-copy">
          <span className="catalog-eyebrow">{site.name}</span>
          <h1>{page.title}</h1>
          {lead && <p>{lead}</p>}
        </div>
        {photo && (
          <div className="catalog-page-hero-media">
            <Image src={photo} alt="" width={1200} height={1400} sizes="(max-width:800px) 92vw, 45vw" preload unoptimized={preview} />
          </div>
        )}
      </section>
      {rest.length > 0 && (
        <article className="catalog-page-body">
          {rest.map((block, i) =>
            block.type === "h" ? (
              <h2 key={i}>{block.text[0]}</h2>
            ) : block.type === "list" ? (
              <ul key={i}>
                {block.text.map((item, j) => (
                  <li key={j}>{item}</li>
                ))}
              </ul>
            ) : (
              <p key={i}>{block.text[0]}</p>
            ),
          )}
        </article>
      )}
      {gallery.length >= 2 && (
        <section className="catalog-page-gallery" aria-hidden="true">
          {gallery.map((p) => (
            <div key={p.id}>
              <Image src={p.image!} alt="" width={600} height={750} sizes="(max-width:800px) 46vw, 30vw" unoptimized={preview} />
            </div>
          ))}
        </section>
      )}
      {picks.length > 0 && (
        <section className="catalog-section">
          <div className="catalog-section-title">
            <div>
              <h2>Shop {site.name}</h2>
            </div>
            {site.mode === "catalog" && (
              <Link className="catalog-link" href={`${base}/shop`}>
                View all <ArrowRight size={16} />
              </Link>
            )}
          </div>
          <div className="catalog-grid">
            {picks.map((p) => (
              <ProductCard key={p.id} product={p} preview={preview} />
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
