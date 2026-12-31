"use client";
import Link from "next/link";
import { ArrowRight, Search } from "lucide-react";
import { ProductCard } from "./site-view";
import { useShop, useShopProducts } from "./store-cart";

/** A storefront's "page not found", inside the store's own header and footer (app/shops/[storeId]/layout.tsx). */
export function SiteMissing() {
  const base = useShop()?.base ?? "", products = useShopProducts(), several = products.length > 1;
  const shown = [...products.filter((product) => !product.soldOut), ...products.filter((product) => product.soldOut)].slice(0, 4);
  return (
    <main className="catalog-missing">
      <div className="catalog-missing-head">
        <h1>We can’t find that page</h1>
        <p>The address may be mistyped, or the page may have been taken down.</p>
        {several && <form action={`${base}/shop`} role="search" className="catalog-missing-search">
          <Search size={18} aria-hidden="true" />
          <input type="search" name="q" aria-label="Search the shop" placeholder="Search the shop" autoComplete="off" />
          <button type="submit">Search</button>
        </form>}
        <Link href={several ? `${base}/shop` : base || "/"} className="catalog-button">{several ? "Shop all products" : "Go to the shop"}<ArrowRight size={17} aria-hidden="true" /></Link>
      </div>
      {shown.length > 0 && <section aria-labelledby="missing-products" className="catalog-missing-products">
        <h2 id="missing-products">{several ? "While you’re here" : "What we sell"}</h2>
        <div className="catalog-grid">{shown.map((product) => <ProductCard key={product.id} product={product} />)}</div>
      </section>}
    </main>
  );
}
