"use client";
import { useState, createContext, useContext } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowUpRight,
  ArrowRight,
  ShoppingBag,
  Search,
  Menu,
  X,
  Package,
  Download,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  siteVariables,
  siteLink,
  siteMediaSrc,
  type StoreSite,
  type SiteProduct,
  productsForSite,
} from "@/lib/store-site";
import { SiteCartButton, useStoreCart } from "./store-cart";

const BrowsePreview = createContext(false);
const money = (price: number, currency: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency }).format(
    price / 100,
  );
export function SiteFrame({
  site,
  base,
  children,
  preview = false,
  mediaUrls = {},
  browsePreview = false,
}: {
  site: StoreSite;
  base: string;
  children: React.ReactNode;
  preview?: boolean;
  mediaUrls?: Record<string, string>;
  browsePreview?: boolean;
}) {
  const [menu, setMenu] = useState(false);
  return (
    <BrowsePreview.Provider value={browsePreview}>
      <div
        className={`catalog-site ${preview ? "is-preview" : ""} ${browsePreview ? "is-browse-preview" : ""}`}
        data-layout={site.look.layout}
        style={siteVariables(site.look) as React.CSSProperties}
      >
        {site.announcement && (
          <div className="catalog-announcement">{site.announcement}</div>
        )}
        <header className="catalog-header">
          <Link href={base || "/"} className="catalog-brand">
            {site.logoPath ? (
              <Image
                src={
                  mediaUrls[siteMediaSrc(site.logoPath)] ??
                  siteMediaSrc(site.logoPath)
                }
                alt={site.name}
                width={180}
                height={60}
                unoptimized={preview}
              />
            ) : (
              site.name
            )}
          </Link>
          <nav aria-label="Store navigation" data-open={menu}>
            {site.navigation.map((n, i) => (
              <Link
                key={i}
                href={siteLink(n.target, site, base)}
                onClick={() => setMenu(false)}
              >
                {n.label}
              </Link>
            ))}
          </nav>
          <div>
            <SiteCartButton />
            <Button
              variant="ghost"
              size="icon"
              className="catalog-mobile-menu"
              aria-expanded={menu}
              aria-label={menu ? "Close navigation" : "Open navigation"}
              onClick={() => setMenu(!menu)}
            >
              {menu ? <X size={20} /> : <Menu size={20} />}
            </Button>
          </div>
        </header>
        <div className="catalog-content">{children}</div>
        <footer className="catalog-footer">
          <div>
            <strong>{site.name}</strong>
            <p>{site.description}</p>
          </div>
          <nav aria-label="Footer">
            {site.pages.map((p) => (
              <Link key={p.id} href={`${base}/pages/${p.slug}`}>
                {p.title}
              </Link>
            ))}
            <Link href={`${base}/support`}>Contact</Link>
            <Link href={`${base}/privacy`}>Privacy</Link>
            <Link href={`${base}/terms`}>Terms</Link>
            <Link href={`${base}/refunds`}>Returns & refunds</Link>
          </nav>
          <small>
            © {new Date().getFullYear()} {site.name}
            <span>Secure payments by Stripe</span>
          </small>
        </footer>
      </div>
    </BrowsePreview.Provider>
  );
}
export function ProductCard({
  product,
  preview = false,
}: {
  product: SiteProduct;
  preview?: boolean;
}) {
  const cart = useStoreCart(),
    browsePreview = useContext(BrowsePreview);
  const [variant, setVariant] = useState(product.variants[0]?.id ?? "");
  const selected = product.variants.find((v) => v.id === variant);
  const image = selected?.image || product.image;
  return (
    <article className="catalog-product">
      <Link
        href={product.href}
        className="catalog-product-image"
        tabIndex={preview && !browsePreview ? -1 : undefined}
      >
        {image ? (
          <Image
            src={image}
            alt={product.name}
            width={600}
            height={750}
            sizes="(max-width:600px) 45vw, 30vw"
            unoptimized={preview}
          />
        ) : (
          <span className="catalog-product-placeholder">
            {product.kind === "physical" ? (
              <Package size={48} strokeWidth={1} />
            ) : (
              <Download size={48} strokeWidth={1} />
            )}
            <small>
              {preview ? "Add your product photography" : "Product details"}
            </small>
          </span>
        )}
        {product.draft && preview && (
          <b className="catalog-draft-label">Draft</b>
        )}
        <span className="catalog-image-arrow">
          <ArrowUpRight size={18} />
        </span>
      </Link>
      <div className="catalog-product-heading">
        <Link href={product.href}>{product.name}</Link>
        <span>
          {(selected?.price ?? product.price) != null
            ? money(selected?.price ?? product.price!, product.currency)
            : "Coming soon"}
        </span>
      </div>
      <p>{product.tagline}</p>
      {product.kind === "physical" && product.variants.length > 1 && (
        <Select
          items={product.variants.map((v) => ({ value: v.id, label: v.label }))}
          value={variant}
          onValueChange={(v) => setVariant(v ?? "")}
        >
          <SelectTrigger aria-label={`Options for ${product.name}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {product.variants.map((v) => (
              <SelectItem key={v.id} value={v.id}>
                {v.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Button
        variant="outline"
        className="catalog-add"
        disabled={preview || product.price === null || product.draft}
        onClick={() => cart?.add(product, variant)}
      >
        <ShoppingBag size={15} />
        {product.kind === "physical" ? "Add to bag" : "Add download"}
        <ArrowRight size={15} />
      </Button>
    </article>
  );
}
export function SiteHome({
  site,
  products: suppliedProducts,
  base,
  preview = false,
  mediaUrls = {},
}: {
  site: StoreSite;
  products: SiteProduct[];
  base: string;
  preview?: boolean;
  mediaUrls?: Record<string, string>;
}) {
  const products = productsForSite(site, suppliedProducts);
  const hero =
    products.find((p) => p.id === site.heroProductId) ??
    products.find((p) => p.image) ??
    products[0];
  const featured =
    site.mode === "spotlight"
      ? hero
        ? [hero]
        : []
      : site.featuredIds.length
        ? site.featuredIds.flatMap((id) => products.filter((p) => p.id === id))
        : products;
  return (
    <main>
      {site.sections
        .filter((s) => s.enabled)
        .map((section) =>
          section.type === "hero" ? (
            <section className="catalog-hero" key={section.id}>
              <div className="catalog-hero-copy">
                <span className="catalog-eyebrow">
                  {site.name} /{" "}
                  {site.mode === "spotlight"
                    ? "The spotlight"
                    : "The collection"}
                </span>
                <h1>{section.title}</h1>
                {section.text && <p>{section.text}</p>}
                <Link
                  className="catalog-cta"
                  href={
                    site.mode === "spotlight" && hero
                      ? hero.href
                      : `${base}/shop`
                  }
                >
                  {site.mode === "spotlight"
                    ? "Meet your next favorite"
                    : "Explore the collection"}
                  <ArrowUpRight size={18} />
                </Link>
                <small>
                  {site.mode === "catalog"
                    ? `${products.length} considered ${products.length === 1 ? "find" : "finds"}`
                    : (hero?.name ?? "Your next chapter")}
                </small>
              </div>
              <div className="catalog-hero-media">
                {site.heroImagePath || hero?.image ? (
                  <Image
                    src={
                      site.heroImagePath
                        ? (mediaUrls[siteMediaSrc(site.heroImagePath)] ??
                          siteMediaSrc(site.heroImagePath))
                        : hero!.image!
                    }
                    alt={hero?.name ?? site.name}
                    width={1200}
                    height={1300}
                    sizes="(max-width:600px) 90vw, 50vw"
                    preload
                    unoptimized={preview}
                  />
                ) : (
                  <div className="catalog-hero-placeholder">
                    <ShoppingBag size={84} strokeWidth={0.6} />
                    <span>
                      {preview
                        ? "Your imagery takes center stage here."
                        : site.name}
                    </span>
                  </div>
                )}
                {hero && (
                  <span className="catalog-hero-caption">
                    {hero.name}
                    <ArrowUpRight size={17} />
                  </span>
                )}
              </div>
            </section>
          ) : section.type === "collections" ? (
            site.collections.length > 0 && (
              <section className="catalog-section" key={section.id}>
                <div className="catalog-section-title">
                  <h2>{section.title}</h2>
                  <p>{section.text}</p>
                </div>
                <div className="catalog-collections">
                  {site.collections.map((c) => {
                    const photo = products.find(
                      (p) => c.productIds.includes(p.id) && p.image,
                    );
                    return (
                      <Link key={c.id} href={`${base}/collections/${c.slug}`}>
                        <div>
                          {photo?.image ? (
                            <Image
                              src={photo.image}
                              alt=""
                              width={600}
                              height={450}
                              sizes="(max-width:600px) 45vw, 30vw"
                              unoptimized={preview}
                            />
                          ) : (
                            <Package size={40} />
                          )}
                        </div>
                        <h3>
                          {c.name}
                          <ArrowUpRight size={18} />
                        </h3>
                        <span>
                          {
                            products.filter((p) => c.productIds.includes(p.id))
                              .length
                          }{" "}
                          {products.filter((p) => c.productIds.includes(p.id))
                            .length === 1
                            ? "product"
                            : "products"}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </section>
            )
          ) : section.type === "products" ? (
            <section className="catalog-section" key={section.id} id="products">
              <div className="catalog-section-title">
                <h2>{section.title}</h2>
                {section.text && <p>{section.text}</p>}
                {site.mode === "catalog" && (
                  <Link href={`${base}/shop`}>
                    View all
                    <ArrowRight size={16} />
                  </Link>
                )}
              </div>
              <div className="catalog-grid">
                {featured
                  .slice(0, site.mode === "spotlight" ? 1 : 12)
                  .map((p) => (
                    <ProductCard key={p.id} product={p} preview={preview} />
                  ))}
              </div>
              {!featured.length && (
                <div className="catalog-empty">
                  <Package size={34} />
                  <h3>
                    {preview
                      ? "Your first product belongs here."
                      : "Something good is taking shape."}
                  </h3>
                  <p>
                    {preview
                      ? "Add a product to see your store come to life."
                      : "Visit again soon for our newest products."}
                  </p>
                </div>
              )}
            </section>
          ) : (
            <section className="catalog-story catalog-section" key={section.id}>
              <span className="catalog-eyebrow">Our story</span>
              <h2>{section.title}</h2>
              <p>{section.text}</p>
            </section>
          ),
        )}
    </main>
  );
}
export function SiteShop({
  site,
  products: suppliedProducts,
  collection,
  preview = false,
}: {
  site: StoreSite;
  products: SiteProduct[];
  collection?: string;
  preview?: boolean;
}) {
  const products = productsForSite(site, suppliedProducts);
  const [query, setQuery] = useState(""),
    [sort, setSort] = useState("featured"),
    [limit, setLimit] = useState(24);
  const c = site.collections.find((c) => c.slug === collection);
  const visibleProducts =
    site.mode === "spotlight"
      ? products.filter((p) => p.id === (site.heroProductId ?? products[0]?.id))
      : products;
  const list = (
    c
      ? visibleProducts.filter((p) => c.productIds.includes(p.id))
      : visibleProducts
  )
    .filter((p) =>
      `${p.name} ${p.tagline}`.toLowerCase().includes(query.toLowerCase()),
    )
    .toSorted((a, b) =>
      sort === "low"
        ? (a.price ?? Infinity) - (b.price ?? Infinity)
        : sort === "high"
          ? (b.price ?? 0) - (a.price ?? 0)
          : sort === "name"
            ? a.name.localeCompare(b.name)
            : 0,
    );
  const items = [
    { value: "featured", label: "Featured" },
    { value: "low", label: "Price: low to high" },
    { value: "high", label: "Price: high to low" },
    { value: "name", label: "Name" },
  ];
  return (
    <main className="catalog-section catalog-shop">
      <span className="catalog-eyebrow">{site.name}</span>
      <h1>{c?.name ?? "Shop the collection"}</h1>
      {c?.description && <p>{c.description}</p>}
      <div className="catalog-shop-toolbar">
        <label>
          <Search size={17} />
          <Input
            placeholder="Find your next favorite"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(24);
            }}
            aria-label="Search products"
          />
        </label>
        <span aria-live="polite">
          {list.length} {list.length === 1 ? "product" : "products"}
        </span>
        <Select
          items={items}
          value={sort}
          onValueChange={(v) => setSort(v ?? "featured")}
        >
          <SelectTrigger aria-label="Sort products">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((i) => (
              <SelectItem key={i.value} value={i.value}>
                {i.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="catalog-grid">
        {list.slice(0, limit).map((p) => (
          <ProductCard key={p.id} product={p} preview={preview} />
        ))}
      </div>
      {!list.length && (
        <div className="catalog-empty">
          <Search size={32} />
          <h2>No products found.</h2>
          <p>Try another search or explore a different collection.</p>
        </div>
      )}
      {list.length > limit && (
        <Button
          className="catalog-load-more"
          variant="outline"
          onClick={() => setLimit(limit + 24)}
        >
          Show more products
        </Button>
      )}
    </main>
  );
}
