"use client";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ChevronDown, Pause, Play, Quote, ShoppingBag } from "lucide-react";
import { siteLink, siteMediaSrc, type SiteProduct, type SiteSection, type StoreSite } from "@/lib/store-site";
import { money, useStoreCart } from "./store-cart";

// Homepage blocks added for richer storefronts: photo with text, gallery, product spotlight, customer
// quotes, questions and numbers. Each one renders inside BlockFrame, which applies the block's own
// background, spacing and alignment. Blocks with nothing to show stay hidden on the live store and
// show a prompt in the studio preview.

export const RICH_BLOCKS = new Set<SiteSection["type"]>(["feature", "gallery", "spotlight", "testimonials", "faq", "stats"]);

type Context = {
  site: StoreSite;
  products: SiteProduct[];
  featured: SiteProduct[];
  base: string;
  preview: boolean;
  mediaUrls: Record<string, string>;
};

export function blockHref(target: string | null | undefined, { site, products, base }: Pick<Context, "site" | "products" | "base">) {
  if (!target) return null;
  if (target.startsWith("product:")) return products.find((p) => `product:${p.id}` === target)?.href ?? `${base}/shop`;
  return siteLink(target, site, base);
}
const photo = (path: string, mediaUrls: Record<string, string>) => mediaUrls[siteMediaSrc(path)] ?? siteMediaSrc(path);

/**
 * A silent looping video with a pause button. It only starts by itself for visitors who haven't asked
 * their device to reduce motion; everyone else sees the poster until they press play.
 */
export function SiteVideo({ src, poster, className = "" }: { src: string; poster?: string | null; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.muted = true;
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) video.play().catch(() => {});
  }, [src]);
  return (
    <div className={`catalog-video ${className}`}>
      <video
        ref={ref}
        src={src}
        poster={poster ?? undefined}
        muted
        loop
        playsInline
        preload="metadata"
        aria-hidden="true"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      />
      <button
        type="button"
        className="catalog-video-toggle"
        aria-label={playing ? "Pause the video" : "Play the video"}
        onClick={() => {
          const video = ref.current;
          if (!video) return;
          if (video.paused) video.play().catch(() => {});
          else video.pause();
        }}
      >
        {playing ? <Pause size={15} /> : <Play size={15} />}
      </button>
    </div>
  );
}

/** Wraps any homepage block that has its own background, spacing, alignment or screen setting. */
export function BlockFrame({ section, children }: { section: SiteSection; children: React.ReactNode }) {
  if (!children) return null;
  if (!section.tone && !section.spacing && !section.align && !section.show) return <>{children}</>;
  return (
    <div
      data-show-label={section.show === "mobile" ? "Phones only" : section.show === "desktop" ? "Computers and tablets only" : undefined}
      className={[
        "catalog-block",
        section.tone && `tone-${section.tone}`,
        section.spacing && `space-${section.spacing}`,
        section.align && `align-${section.align}`,
        section.show && `show-${section.show}`,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="catalog-block-inner">{children}</div>
    </div>
  );
}

function Heading({ section }: { section: SiteSection }) {
  if (!section.title && !section.text) return null;
  return (
    <div className="catalog-section-title">
      <div>
        {section.title && <h2>{section.title}</h2>}
        {section.text && <p>{section.text}</p>}
      </div>
    </div>
  );
}

function Empty({ section, preview, message }: { section: SiteSection; preview: boolean; message: string }) {
  if (!preview) return null;
  return (
    <section className="catalog-section catalog-block-empty" data-edit={`section:${section.id}`}>
      <strong>{section.title || "New block"}</strong>
      <p>{message}</p>
    </section>
  );
}

function Feature({ section, ctx }: { section: SiteSection; ctx: Context }) {
  const href = blockHref(section.button?.target, ctx);
  return (
    <section className={`catalog-feature catalog-section photo-${section.layout === "right" ? "right" : "left"}`} data-edit={`section:${section.id}`}>
      <div className="catalog-feature-photo">
        {section.videoPath ? (
          <SiteVideo src={photo(section.videoPath, ctx.mediaUrls)} poster={section.imagePath ? photo(section.imagePath, ctx.mediaUrls) : null} />
        ) : section.imagePath ? (
          <Image src={photo(section.imagePath, ctx.mediaUrls)} alt="" width={1100} height={1100} sizes="(max-width:760px) 92vw, 50vw" unoptimized={ctx.preview} />
        ) : (
          <span className="catalog-feature-placeholder">{ctx.preview ? "Click to add a photo" : ""}</span>
        )}
      </div>
      <div className="catalog-feature-copy">
        {section.title && <h2>{section.title}</h2>}
        {section.text && <p>{section.text}</p>}
        {section.button && href && (
          <Link className="catalog-button" href={href}>
            {section.button.label}
            <ArrowRight size={18} />
          </Link>
        )}
      </div>
    </section>
  );
}

function Gallery({ section, ctx }: { section: SiteSection; ctx: Context }) {
  const tiles = (section.items ?? []).filter((item) => item.imagePath);
  if (!tiles.length) return <Empty section={section} preview={ctx.preview} message="Add photos to fill your gallery. It stays hidden until you do." />;
  const href = blockHref(section.button?.target, ctx);
  return (
    <section className="catalog-section catalog-gallery-block" data-edit={`section:${section.id}`}>
      <Heading section={section} />
      <div className={`catalog-gallery ${section.layout === "mosaic" ? "is-mosaic" : "is-grid"}`}>
        {tiles.map((item, i) => {
          const link = blockHref(item.target, ctx);
          const body = (
            <>
              <Image src={photo(item.imagePath!, ctx.mediaUrls)} alt={item.title} fill sizes="(max-width:760px) 50vw, 33vw" unoptimized={ctx.preview} />
              {(item.title || item.text) && (
                <span className="catalog-gallery-caption">
                  {item.title && <strong>{item.title}</strong>}
                  {item.text && <small>{item.text}</small>}
                </span>
              )}
            </>
          );
          return link ? (
            <Link key={i} href={link} className="catalog-gallery-tile">
              {body}
            </Link>
          ) : (
            <div key={i} className="catalog-gallery-tile">
              {body}
            </div>
          );
        })}
      </div>
      {section.button && href && (
        <div className="catalog-block-actions">
          <Link className="catalog-button" href={href}>
            {section.button.label}
            <ArrowRight size={18} />
          </Link>
        </div>
      )}
    </section>
  );
}

function Spotlight({ section, ctx }: { section: SiteSection; ctx: Context }) {
  const cart = useStoreCart();
  const product = ctx.products.find((p) => p.id === section.productId) ?? ctx.featured[0];
  const gallery = product ? (product.images?.length ? product.images : product.image ? [product.image] : []) : [];
  const [shown, setShown] = useState(0);
  if (!product) return <Empty section={section} preview={ctx.preview} message="Add a product to your storefront to spotlight it here." />;
  const low = product.variants.length ? Math.min(...product.variants.map((v) => v.price)) : product.price;
  const options = product.variants.length;
  const buyable = (!product.draft || !!cart?.demo) && low != null && !product.soldOut;
  return (
    <section className="catalog-section catalog-spotlight" data-edit={`section:${section.id}`}>
      <div className="catalog-spotlight-media">
        <div className="catalog-spotlight-main">
          {gallery[shown] ? (
            <Image src={gallery[shown]} alt={product.name} fill sizes="(max-width:760px) 92vw, 50vw" unoptimized={ctx.preview} />
          ) : (
            <ShoppingBag size={56} strokeWidth={0.8} />
          )}
        </div>
        {gallery.length > 1 && (
          <div className="catalog-spotlight-thumbs" role="group" aria-label={`${product.name} photos`}>
            {gallery.slice(0, 5).map((src, i) => (
              <button key={src} type="button" data-live="" aria-pressed={i === shown} aria-label={`Show photo ${i + 1}`} onClick={() => setShown(i)}>
                <Image src={src} alt="" fill sizes="80px" unoptimized={ctx.preview} />
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="catalog-spotlight-copy">
        {section.title && <span className="catalog-eyebrow">{section.title}</span>}
        <h2>{product.name}</h2>
        {low != null && (
          <span className="catalog-spotlight-price">
            {options > 1 && new Set(product.variants.map((v) => v.price)).size > 1 ? "From " : ""}
            {money(low, product.currency)}
          </span>
        )}
        <p>{section.text || product.description || product.tagline}</p>
        <div className="catalog-spotlight-actions">
          {buyable &&
            (options > 1 ? (
              <Link className="catalog-button" href={product.href}>
                Choose options
                <ArrowRight size={18} />
              </Link>
            ) : (
              <button type="button" className="catalog-button" data-live="" onClick={() => cart?.add(product, product.variants[0]?.id)}>
                <ShoppingBag size={17} />
                Add to bag
              </button>
            ))}
          <Link className="catalog-link" href={product.href}>
            View details
          </Link>
        </div>
      </div>
    </section>
  );
}

function Testimonials({ section, ctx }: { section: SiteSection; ctx: Context }) {
  const quotes = (section.items ?? []).filter((item) => item.text.trim());
  if (!quotes.length) return <Empty section={section} preview={ctx.preview} message="Paste what real customers said. This block stays hidden until you add a quote." />;
  return (
    <section className="catalog-section catalog-testimonials" data-edit={`section:${section.id}`}>
      <Heading section={section} />
      <div className="catalog-testimonial-grid">
        {quotes.map((item, i) => (
          <figure key={i}>
            <Quote size={26} aria-hidden="true" />
            <blockquote>{item.text}</blockquote>
            {(item.title || item.imagePath) && (
              <figcaption>
                {item.imagePath && (
                  <span className="catalog-testimonial-photo">
                    <Image src={photo(item.imagePath, ctx.mediaUrls)} alt="" fill sizes="48px" unoptimized={ctx.preview} />
                  </span>
                )}
                {item.title}
              </figcaption>
            )}
          </figure>
        ))}
      </div>
    </section>
  );
}

function Faq({ section, ctx }: { section: SiteSection; ctx: Context }) {
  const questions = (section.items ?? []).filter((item) => item.title.trim());
  if (!questions.length) return <Empty section={section} preview={ctx.preview} message="Add the questions shoppers ask you most. This block stays hidden until you do." />;
  return (
    <section className="catalog-section catalog-faq" data-edit={`section:${section.id}`}>
      <Heading section={section} />
      <div className="catalog-faq-list">
        {questions.map((item, i) => (
          <details key={i}>
            <summary data-live="">
              {item.title}
              <ChevronDown size={18} aria-hidden="true" />
            </summary>
            <p>{item.text}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function Stats({ section, ctx }: { section: SiteSection; ctx: Context }) {
  const facts = (section.items ?? []).filter((item) => item.title.trim());
  if (!facts.length) return <Empty section={section} preview={ctx.preview} message="Add a few true facts, like “12 years” or “Made in Lisbon”. Hidden until you do." />;
  return (
    <section className="catalog-section catalog-stats" data-edit={`section:${section.id}`}>
      <Heading section={section} />
      <dl>
        {facts.map((item, i) => (
          <div key={i}>
            <dt>{item.title}</dt>
            {item.text && <dd>{item.text}</dd>}
          </div>
        ))}
      </dl>
    </section>
  );
}

/** One of the rich homepage blocks. */
export function SiteBlock({ section, ctx }: { section: SiteSection; ctx: Context }) {
  switch (section.type) {
    case "feature":
      return <Feature section={section} ctx={ctx} />;
    case "gallery":
      return <Gallery section={section} ctx={ctx} />;
    case "spotlight":
      return <Spotlight section={section} ctx={ctx} />;
    case "testimonials":
      return <Testimonials section={section} ctx={ctx} />;
    case "faq":
      return <Faq section={section} ctx={ctx} />;
    case "stats":
      return <Stats section={section} ctx={ctx} />;
    default:
      return null;
  }
}
