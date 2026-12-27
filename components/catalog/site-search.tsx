"use client";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Package, Search, X } from "lucide-react";
import { searchCollections, searchProducts } from "@/lib/product-search";
import { productsForSite, type SiteProduct, type StoreSite } from "@/lib/store-site";
import { productPrice } from "./store-cart";

// Search without leaving the page (StoreSite.search): one dialog, shown in the middle of the screen, as a
// panel from the top or from the side. Without a style chosen, the search icon opens the shop page.

const SHOWN = 8;

/** The search icon in the header, or a search box in its place. */
export function SearchButton({ site, base, onOpen }: { site: StoreSite; base: string; onOpen: (() => void) | null }) {
  if (!site.search || !onOpen)
    return (
      <Link href={`${base}/shop`} className="catalog-icon-button catalog-search-link" aria-label="Search products">
        <Search size={20} />
      </Link>
    );
  return (
    <button
      type="button"
      className={`catalog-icon-button catalog-search-link${site.search === "bar" ? " catalog-search-box" : ""}`}
      aria-label="Search products"
      aria-haspopup="dialog"
      data-live=""
      onClick={onOpen}
    >
      <Search size={20} />
      {site.search === "bar" && <span>Search</span>}
    </button>
  );
}

export function SearchDialog({
  site,
  base,
  products: supplied,
  preview = false,
  onClose,
}: {
  site: StoreSite;
  base: string;
  products: SiteProduct[];
  preview?: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null), input = useRef<HTMLInputElement>(null), all = useRef<HTMLAnchorElement>(null);
  const [query, setQuery] = useState("");
  // Opened as a native modal: focus stays inside, Esc closes it and the page behind can't be used.
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    input.current?.focus();
  }, []);
  const close = () => dialog.current?.close();
  const products = productsForSite(site, supplied), typed = query.trim();
  const found = searchProducts(products, typed, site.collections);
  const featured = products.filter((p) => site.featuredIds.includes(p.id));
  const shown = typed ? found : featured.length ? featured : products;
  const collections = typed ? searchCollections(site.collections, typed) : site.collections;
  const style = site.search === "bar" ? "popup" : site.search;
  /** The arrow keys move through the results; everything also works with Tab. */
  function move(event: React.KeyboardEvent) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const stops = [input.current, ...(dialog.current?.querySelectorAll<HTMLElement>(".catalog-find-results a, .catalog-find-all") ?? [])];
    const at = stops.indexOf(document.activeElement as HTMLElement & HTMLInputElement);
    if (at < 0) return;
    event.preventDefault();
    stops[Math.max(0, Math.min(stops.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)))]?.focus();
  }
  return (
    <dialog
      ref={dialog}
      className="catalog-find"
      data-style={style}
      data-live=""
      aria-label="Search products"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) close();
      }}
      onKeyDown={move}
    >
      <div className="catalog-find-panel">
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            all.current?.click();
          }}
        >
          <Search size={20} aria-hidden="true" />
          <input
            ref={input}
            type="search"
            value={query}
            maxLength={80}
            placeholder="Search products"
            aria-label="Search products"
            autoComplete="off"
            enterKeyHint="search"
            onChange={(event) => setQuery(event.target.value)}
          />
          <button type="button" className="catalog-icon-button" aria-label="Close search" onClick={close}>
            <X size={20} />
          </button>
        </form>
        <div className="catalog-find-body">
          <p className="catalog-sr-only" role="status">
            {typed ? `${found.length} ${found.length === 1 ? "product" : "products"} found` : ""}
          </p>
          {collections.length > 0 && (
            <div className="catalog-find-group">
              <h3>Collections</h3>
              <div className="catalog-find-collections">
                {collections.slice(0, SHOWN).map((c) => (
                  <Link key={c.id} href={`${base}/collections/${c.slug}`} onClick={close}>
                    {c.name}
                  </Link>
                ))}
              </div>
            </div>
          )}
          {shown.length > 0 ? (
            <div className="catalog-find-group">
              <h3>{typed ? "Products" : featured.length ? "Featured" : "All products"}</h3>
              <ul className="catalog-find-results">
                {shown.slice(0, SHOWN).map((product) => (
                  <li key={product.id}>
                    <Link href={product.href} onClick={close}>
                      <span className="catalog-find-photo">
                        {product.image ? (
                          <Image src={product.image} alt="" width={240} height={240} sizes={style === "top" ? "(max-width:760px) 64px, 180px" : "64px"} unoptimized={preview} />
                        ) : (
                          <Package size={24} strokeWidth={1.25} aria-hidden="true" />
                        )}
                      </span>
                      <span>
                        <strong>{product.name}</strong>
                        <small>{product.soldOut ? "Sold out" : productPrice(product)}</small>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="catalog-find-empty">
              <strong>{typed ? `No products match “${typed}”` : "No products yet"}</strong>
              {typed && <p>Check the spelling or try a shorter word.</p>}
            </div>
          )}
        </div>
        <footer>
          <Link
            ref={all}
            className="catalog-find-all"
            href={typed && found.length ? `${base}/shop?q=${encodeURIComponent(typed)}` : `${base}/shop`}
            onClick={close}
          >
            {typed && found.length ? `See all results (${found.length})` : "Browse all products"}
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </footer>
      </div>
    </dialog>
  );
}
