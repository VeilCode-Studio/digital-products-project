"use client";
import Image from "next/image";
import { Package, Download } from "lucide-react";
import type { SiteProduct } from "@/lib/store-site";
import { ProductCard } from "@/components/catalog/site-view";
import { money, useStoreCart } from "@/components/catalog/store-cart";

// "You might also like" on a product page. Inside a storefront the cards are the storefront's own, with
// Add to bag; a standalone store page has no bag, so its cards simply link to each product.

function price(product: SiteProduct) {
  const prices = product.variants.length ? product.variants.map((v) => v.price) : product.price != null ? [product.price] : [];
  if (!prices.length) return null;
  const low = Math.min(...prices);
  return `${low !== Math.max(...prices) ? "From " : ""}${money(low, product.currency)}`;
}

export function RelatedProducts({ id, title, layout, products }: {
  id: string; title: string; layout: "grid" | "row"; products: SiteProduct[];
}) {
  const cart = useStoreCart();
  if (!products.length) return null;
  const headingId = `${id}-title`;
  return (
    <section className={`st-section st-related layout-${layout}`} id={id} aria-labelledby={headingId}>
      <div className="st-shell">
        <header className="st-heading center"><h2 id={headingId}>{title || "You might also like"}</h2></header>
        {cart ? (
          <div className="st-related-list" data-count={products.length}>
            {products.map((product) => <ProductCard key={product.id} product={product} preview={cart.demo} />)}
          </div>
        ) : (
          <ul className="st-related-list" data-count={products.length}>
            {products.map((product) => (
              <li key={product.id}>
                <a className="st-related-card" href={product.href}>
                  <span className="st-related-image">
                    {product.image
                      ? <Image src={product.image} alt="" fill sizes="(max-width: 700px) 46vw, 24vw" />
                      : product.kind === "physical" ? <Package size={36} strokeWidth={1.2} aria-hidden /> : <Download size={36} strokeWidth={1.2} aria-hidden />}
                  </span>
                  <span className="st-related-name">{product.name}</span>
                  {price(product) && <span className="st-related-price">{price(product)}</span>}
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
