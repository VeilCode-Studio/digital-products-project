"use client";
import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { ThemeProduct } from "@/lib/complete-themes";
import type { SiteProduct } from "@/lib/store-site";
import { PreviewBuyBox } from "./product-extras";

/**
 * A complete theme's sample product in the theme preview: its photos (pick one from the thumbnails),
 * options and bag, and the story, details and questions the installed product page will carry.
 */
export function ThemeProductPage({ product, sample, storeName, base }: {
  product: SiteProduct;
  sample: ThemeProduct;
  storeName: string;
  base: string;
}) {
  const ownImages = product.images?.length ? product.images : product.image ? [product.image] : [];
  // An option's own photo joins the gallery if it isn't one of the product's photos already.
  const extra = product.variants.flatMap((v) => (v.image && !ownImages.includes(v.image) ? [v.image] : []));
  const images = [...ownImages, ...new Set(extra)];
  const [shown, setShown] = useState(0);
  const showVariant = (variant: SiteProduct["variants"][number]) => {
    const at = variant.image ? images.indexOf(variant.image) : -1;
    if (at >= 0) setShown(at);
  };
  return (
    <main className="theme-product">
      <Link className="theme-product-back" href={`${base}/shop`}>
        <ArrowLeft size={15} aria-hidden="true" /> All products
      </Link>
      <div className="theme-product-top">
        <div className="theme-product-gallery">
          {images[shown] && (
            <div className="theme-product-main">
              <Image src={images[shown]} alt={product.name} fill sizes="(max-width: 860px) 92vw, 50vw" priority />
            </div>
          )}
          {images.length > 1 && (
            <div className="theme-product-thumbs">
              {images.map((src, i) => (
                <button
                  key={src}
                  type="button"
                  aria-label={`Show photo ${i + 1} of ${images.length}`}
                  aria-pressed={i === shown}
                  onClick={() => setShown(i)}
                >
                  <Image src={src} alt="" fill sizes="88px" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="theme-product-info">
          <span className="catalog-eyebrow">{storeName}</span>
          <h1>{product.name}</h1>
          <p>{product.tagline}</p>
          <PreviewBuyBox product={product} onVariant={showVariant} />
          {sample.highlights.length > 0 && (
            <ul className="theme-product-highlights">
              {sample.highlights.map((line) => <li key={line}>{line}</li>)}
            </ul>
          )}
        </div>
      </div>

      <section className="theme-product-story">
        <h2>{sample.headline}</h2>
        <p>{product.description}</p>
      </section>

      {sample.benefits.length > 0 && (
        <section className="theme-product-benefits" aria-label="Why you'll love it">
          {sample.benefits.map((benefit) => (
            <div key={benefit.title}>
              <h3>{benefit.title}</h3>
              <p>{benefit.text}</p>
            </div>
          ))}
        </section>
      )}

      <div className="theme-product-more">
        {sample.specs.length > 0 && (
          <section>
            <h2>Details</h2>
            <dl>
              {sample.specs.map((spec) => (
                <div key={spec.label}>
                  <dt>{spec.label}</dt>
                  <dd>{spec.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        {sample.faq.length > 0 && (
          <section>
            <h2>Questions</h2>
            {sample.faq.map((entry) => (
              <details key={entry.question}>
                <summary>{entry.question}</summary>
                <p>{entry.answer}</p>
              </details>
            ))}
          </section>
        )}
      </div>
    </main>
  );
}
