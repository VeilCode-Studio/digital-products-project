"use client";
import { usePathname } from "next/navigation";
import { Fragment, useState, useSyncExternalStore, createContext, useContext, useMemo, useEffect, useId, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowUpRight,
  ArrowRight,
  ShoppingBag,
  Search,
  Check,
  Quote,
  Menu,
  Package,
  Download,
  SlidersHorizontal,
  X,
  Plus,
  ChevronDown,
} from "lucide-react";
import {
  siteVariables,
  siteLink,
  siteMediaSrc,
  POLICY_PAGES,
  SOCIAL_NETWORKS,
  type StoreSite,
  type SiteProduct,
  type SiteSection,
  productsForSite,
} from "@/lib/store-site";
import {
  Drawer,
  SaveButton,
  SiteCartButton,
  SiteSavedButton,
  useSavedItems,
  priceRange,
  productPrice,
  useShop,
  useStoreCart,
} from "./store-cart";
import { NewsletterForm } from "./product-extras";
import { useShipTo } from "@/components/storefront/delivery";
import { US_ONLY } from "@/lib/shipping-countries";
import { copyFor, destinationIn } from "@/lib/shipping-copy";
import { Countdown } from "@/components/countdown";
import type { LiveSale } from "@/lib/sales-shared";
import { searchProducts } from "@/lib/product-search";
import { SearchButton, SearchDialog } from "./site-search";
import {
  BlockFrame,
  blockAnchor,
  blockHref,
  BlockLabel,
  BlockLink,
  BlockTextLink,
  headingText,
  photo,
  RICH_BLOCKS,
  SideHero,
  SimpleProducts,
  SiteBlock,
  SiteVideo,
  ValueColumns,
  ReviewQuote,
} from "./site-blocks";
import type { PlacedReviews } from "@/lib/review-refs";

// Everything a shopper sees on a storefront. Styled only by catalog-site.css and the store's own look
// (colours, fonts, corners), so it renders the same on the live site, in previews and in the builder.

const BrowsePreview = createContext(false);
const noChanges = () => () => {};
const HELP_LINKS = Object.entries(POLICY_PAGES);

/** The sale until the moment it ends, so a page left open goes back to the store's own announcement by itself. */
function useSelling(sale: LiveSale | null) {
  const [over, setOver] = useState<string | null>(null);
  const endsAt = sale?.endsAt;
  useEffect(() => {
    if (!endsAt) return;
    const check = () => { if (Date.parse(endsAt) <= Date.now()) setOver(endsAt); };
    const timer = setInterval(check, 1000);
    return () => clearInterval(timer);
  }, [endsAt]);
  return sale && over !== sale.endsAt ? sale : null;
}

export function SiteFrame({
  site,
  base,
  children,
  preview = false,
  mediaUrls = {},
  browsePreview = false,
  current,
  products,
  sale = null,
}: {
  site: StoreSite;
  base: string;
  /** What shoppers can search without leaving the page (site.search). */
  products?: SiteProduct[];
  /** The sale running here (lib/sales.ts). Its bars stand in for the store's own until it ends. */
  sale?: LiveSale | null;
  /** The page the studio is showing. Everywhere else it comes from the address. */
  current?: string;
  children: React.ReactNode;
  preview?: boolean;
  mediaUrls?: Record<string, string>;
  browsePreview?: boolean;
}) {
  const [menu, setMenu] = useState(false), [searching, setSearching] = useState(false);
  // Read after loading: a shop on its own domain is built under a different address than shoppers see.
  const path = usePathname(), loaded = useSyncExternalStore(noChanges, () => true, () => false);
  const here = current ?? (loaded ? path : null);
  // An offer for US orders isn't shown to someone who chose another country to deliver to.
  const shop = useShop(), delivery = useStoreCart()?.delivery ?? US_ONLY;
  const shipTo = useShipTo(shop?.storeId ?? "", preview ? US_ONLY : delivery);
  const selling = useSelling(sale);
  // Nor is "free over $50" once the store's amount is another one, or none.
  const to = destinationIn(delivery, shipTo), freeFrom = site.freeShipping?.threshold ?? null;
  const announcement = copyFor(selling?.announcement ?? site.announcement ?? "", preview || shipTo !== "US" ? to : { ...to, us: { freeFrom } });
  const countdown = selling?.countdown ? { label: selling.countdown, endsAt: selling.endsAt } : site.countdown;
  const logo = site.logoPath
    ? (mediaUrls[siteMediaSrc(site.logoPath)] ?? siteMediaSrc(site.logoPath))
    : null;
  const brand = logo ? (
    <Image src={logo} alt={site.name} width={180} height={60} loading="eager" unoptimized={preview} />
  ) : (
    site.name
  );
  return (
    <BrowsePreview.Provider value={browsePreview}>
      <div
        className={`catalog-site ${preview ? "is-preview" : ""} ${browsePreview ? "is-browse-preview" : ""}`}
        data-layout={site.look.layout}
        data-header={site.look.header ?? "bar"}
        data-hero={site.look.hero ?? "split"}
        data-header-layout={site.look.headerLayout ?? "classic"}
        data-sticky={site.look.stickyHeader === false ? "off" : undefined}
        data-footer={site.look.footerLayout ?? "columns"}
        data-pills={site.look.pills ?? "wrap"}
        data-menu-line={site.look.menuLine ? "on" : undefined}
        data-announcement={site.look.announcementItalic ? "italic" : undefined}
        data-arrows={site.look.buttonArrows === false ? "off" : undefined}
        style={siteVariables(site.look) as React.CSSProperties}
      >
        {announcement && (
          <div className="catalog-announcement" data-edit="home">{announcement}</div>
        )}
        {countdown && (
          <div data-edit="home">
            <Countdown key={countdown.endsAt} endsAt={countdown.endsAt} hideWhenEnded className="catalog-countdown">
              <span>{countdown.label || "Sale ends in"}</span>
            </Countdown>
          </div>
        )}
        <header className="catalog-header" data-edit="look">
          <div className="catalog-header-inner">
            <button
              type="button"
              className="catalog-icon-button catalog-mobile-menu"
              aria-label="Open menu"
              aria-expanded={menu}
              onClick={() => setMenu(true)}
            >
              <Menu size={21} />
            </button>
            <Link href={base || "/"} className="catalog-brand">
              {brand}
            </Link>
            <nav aria-label="Store navigation">
              {site.navigation.map((n, i) => (
                <Link key={i} href={siteLink(n.target, site, base)} aria-current={siteLink(n.target, site, base) === here ? "page" : undefined}>
                  {n.label}
                </Link>
              ))}
            </nav>
            <div className="catalog-header-actions">
              {site.mode === "catalog" && (
                <SearchButton site={site} base={base} onOpen={products ? () => setSearching(true) : null} />
              )}
              <SiteSavedButton />
              <SiteCartButton />
            </div>
          </div>
        </header>
        <Drawer open={menu} onClose={() => setMenu(false)} title={site.name} side="left">
          <nav className={`catalog-menu${site.look.menuLine ? " marks-current" : ""}`} aria-label="Menu">
            {site.navigation.map((n, i) => (
              <Link key={i} href={siteLink(n.target, site, base)} aria-current={siteLink(n.target, site, base) === here ? "page" : undefined} onClick={() => setMenu(false)}>
                {n.label}
                <ArrowRight size={18} />
              </Link>
            ))}
          </nav>
          <nav className="catalog-menu-help" aria-label="Help">
            {HELP_LINKS.map(([path, label]) => (
              <Link key={path} href={`${base}/${path}`} onClick={() => setMenu(false)}>
                {label}
              </Link>
            ))}
          </nav>
          <SocialLinks site={site} />
        </Drawer>
        {searching && products && <SearchDialog site={site} base={base} products={products} preview={preview} onClose={() => setSearching(false)} />}
        <div className="catalog-content">{children}</div>
        {site.look.footerLayout === "row" ? <RowFooter site={site} base={base} brand={brand} /> : <footer className="catalog-footer" data-edit="basics">
          <div className="catalog-footer-inner">
            <div className="catalog-footer-brand">
              <strong>{site.name}</strong>
              {(site.footerNote || site.description) && <p>{site.footerNote || site.description}</p>}
              <SocialLinks site={site} />
            </div>
            <nav aria-label="Shop">
              <h3>Shop</h3>
              <Link href={site.mode === "catalog" ? `${base}/shop` : siteLink("shop", site, base)}>
                {site.mode === "catalog" ? "All products" : "The product"}
              </Link>
              {site.collections.slice(0, 6).map((c) => (
                <Link key={c.id} href={`${base}/collections/${c.slug}`}>
                  {c.name}
                </Link>
              ))}
              {site.giftCards?.enabled && <Link href={`${base}/gift-card`}>Gift cards</Link>}
            </nav>
            {site.pages.length > 0 && (
              <nav aria-label="About">
                <h3>About</h3>
                {site.pages.map((p) => (
                  <Link key={p.id} href={`${base}/pages/${p.slug}`}>
                    {p.title}
                  </Link>
                ))}
              </nav>
            )}
            <nav aria-label="Help">
              <h3>Help</h3>
              {HELP_LINKS.map(([path, label]) => (
                <Link key={path} href={`${base}/${path}`}>
                  {label}
                </Link>
              ))}
              <Link href={`${base}/privacy#choices`}>Your privacy choices</Link>
            </nav>
          </div>
          {site.look.footerLayout === "statement" && (
            <div
              className="catalog-footer-statement"
              aria-hidden="true"
              style={{ "--statement-chars": Math.max(site.name.length, 6) } as React.CSSProperties}
            >
              <span>{site.name}</span>
            </div>
          )}
          <div className="catalog-footer-base">
            <span>
              © {new Date().getFullYear()} {site.name}
            </span>
            <span>Secure payments by Stripe</span>
          </div>
        </footer>}
      </div>
    </BrowsePreview.Provider>
  );
}

/** The whole footer in one row: the logo, a thin line, the footer message, then the links. */
function RowFooter({ site, base, brand }: { site: StoreSite; base: string; brand: React.ReactNode }) {
  const message = site.footerNote || site.description;
  const links = [
    [site.mode === "catalog" ? `${base}/shop` : siteLink("shop", site, base), "Shop"],
    ...site.pages.map((page) => [`${base}/pages/${page.slug}`, page.title]),
    ...(site.giftCards?.enabled ? [[`${base}/gift-card`, "Gift cards"]] : []),
    [`${base}/support`, "Contact"],
    [`${base}/refunds`, "Shipping and returns"],
    [`${base}/privacy`, "Privacy"],
    [`${base}/privacy#choices`, "Your privacy choices"],
    [`${base}/terms`, "Terms"],
  ];
  return (
    <footer className="catalog-footer catalog-footer-row" data-edit="basics">
      <div className="catalog-footer-row-inner">
        <Link href={base || "/"} className="catalog-brand">{brand}</Link>
        {message && <p>{message}</p>}
        <div className="catalog-footer-row-links">
          <nav aria-label="Footer">
            {links.map(([href, label]) => <Link key={href} href={href}>{label}</Link>)}
          </nav>
          <SocialLinks site={site} />
        </div>
      </div>
    </footer>
  );
}

/** The store's social profiles, named in words so every visitor and screen reader knows where each goes. */
function SocialLinks({ site }: { site: StoreSite }) {
  if (!site.social?.length) return null;
  return (
    <ul className="catalog-social" aria-label="Follow us">
      {site.social.map((link) => (
        <li key={link.network}>
          <a href={link.url} target="_blank" rel="noopener noreferrer me">
            {SOCIAL_NETWORKS[link.network].label}
            <ArrowUpRight size={13} aria-hidden="true" />
          </a>
        </li>
      ))}
    </ul>
  );
}

export function ProductCard({
  product,
  preview = false,
  priority,
}: {
  product: SiteProduct;
  preview?: boolean;
  /**
   * Cards in the first rows of a shop page: "high" is the likely largest photo (one card only, so
   * the boost isn't diluted); "eager" loads at once instead of waiting to scroll into view.
   */
  priority?: "high" | "eager";
}) {
  const cart = useStoreCart(),
    browsePreview = useContext(BrowsePreview);
  // On hover the card shows the product's next gallery photo, or another option's photo.
  const second =
    product.images?.find((image) => image !== product.image) ??
    product.variants.find((v) => v.image && v.image !== product.image)?.image;
  const options = product.kind === "physical" ? product.variants.length : 0;
  // A draft preview has a working bag (checkout stays off); elsewhere drafts can't be bought.
  const buyable = (!product.draft || !!cart?.demo) && !product.soldOut;
  const unavailable = !cart || !buyable || product.price === null || !!product.variants[0]?.soldOut;
  const focusable = preview && !browsePreview ? -1 : undefined;
  return (
    <article className="catalog-product">
      <div className="catalog-product-media">
        <Link href={product.href} className="catalog-product-image" tabIndex={focusable} aria-label={product.name}>
          {product.image ? (
            <>
              <Image
                src={product.image}
                alt=""
                width={600}
                height={750}
                sizes="(max-width:600px) 48vw, (max-width:1100px) 33vw, 25vw"
                unoptimized={preview}
                loading={priority ? "eager" : undefined}
                fetchPriority={priority === "high" ? "high" : undefined}
              />
              {second && (
                <Image
                  className="catalog-product-alt"
                  src={second}
                  alt=""
                  width={600}
                  height={750}
                  sizes="(max-width:600px) 48vw, (max-width:1100px) 33vw, 25vw"
                  unoptimized={preview}
                  // Only shown on hover: it never competes with the photos people see first.
                  fetchPriority="low"
                />
              )}
            </>
          ) : (
            <span className="catalog-product-placeholder">
              {product.kind === "physical" ? (
                <Package size={44} strokeWidth={1} />
              ) : (
                <Download size={44} strokeWidth={1} />
              )}
              <small>{preview ? "Add your product photography" : product.name}</small>
            </span>
          )}
        </Link>
        <div className="catalog-product-badges">
          {product.draft && preview && <b>Draft</b>}
          {product.kind === "digital" && <b>Digital</b>}
          {product.soldOut && <b>Sold out</b>}
        </div>
        <SaveButton product={product} />
        {buyable &&
          (options > 1 ? (
            <Link href={product.href} className="catalog-quick" tabIndex={focusable}>
              <Plus size={16} />
              <span>Choose options</span>
            </Link>
          ) : (
            <button
              type="button"
              className="catalog-quick"
              data-live=""
              disabled={unavailable}
              onClick={() => cart?.add(product, product.variants[0]?.id)}
              aria-label={`Add ${product.name} to bag`}
            >
              <ShoppingBag size={16} />
              <span>Add to bag</span>
            </button>
          ))}
      </div>
      <div className="catalog-product-info">
        <Link href={product.href} tabIndex={focusable}>
          {product.name}
        </Link>
        <span className="catalog-price">
          {productPrice(product)}
        </span>
      </div>
      {product.tagline && <p>{product.tagline}</p>}
      {options > 1 && <small className="catalog-options">{options} options</small>}
    </article>
  );
}

type SectionsProps = {
  site: StoreSite;
  products: SiteProduct[];
  base: string;
  preview?: boolean;
  mediaUrls?: Record<string, string>;
  /** The buyers' reviews the blocks use (lib/review-marketing.ts siteReviews); one that isn't here doesn't show. */
  reviews?: PlacedReviews;
};
export function SiteHome(props: SectionsProps) {
  return (
    <main>
      <SiteSections {...props} sections={props.site.sections} />
    </main>
  );
}

/**
 * A stack of section blocks: the homepage's, or a custom page's own (`page`). On a custom page the blocks
 * don't borrow the homepage's words, such as the store name above the hero or its automatic links.
 */
export function SiteSections({
  site,
  sections,
  page = false,
  products: suppliedProducts,
  base,
  preview = false,
  mediaUrls = {},
  reviews = {},
}: SectionsProps & { sections: SiteSection[]; page?: boolean }) {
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
  const ctx = { site, products, featured, base, preview, mediaUrls, sections, reviews };
  const shown = sections.filter((s) => s.enabled);
  /** The products a block shows: the owner's picks that are still on sale here, or the featured ones. */
  const shelf = (section: SiteSection) => {
    const picked = (section.productIds ?? []).flatMap((id) => products.filter((p) => p.id === id));
    return picked.length ? picked : section.layout === "simple" ? featured.slice(0, 3) : featured;
  };
  const storyLabel = page ? undefined : "Our story";
  const firstHero = shown.find((s) => s.type === "hero");
  // Only blocks that a link scrolls to get a marker, so every other page keeps its exact structure.
  const scrolledTo = new Set(shown.flatMap((s) => [s.button?.target, s.link?.target, ...(s.items ?? []).map((item) => item.target)]));
  return (
    <>
      {shown.map((section) => (
          <Fragment key={section.id}>
          {scrolledTo.has(`section:${section.id}`) && <span className="catalog-anchor" id={blockAnchor(section.id)} tabIndex={-1} />}
          <BlockFrame section={section}>
          {RICH_BLOCKS.has(section.type) ? (
            <SiteBlock section={section} ctx={ctx} />
          ) : section.type === "values" && section.layout === "columns" ? (
            <ValueColumns section={section} preview={preview} />
          ) : section.type === "hero" && (page || section.layout) ? (
            <SideHero
              section={section}
              ctx={ctx}
              label={page ? undefined : site.name}
              image={
                page && section.imagePath
                  ? photo(section.imagePath, mediaUrls)
                  : site.heroImagePath
                    ? photo(site.heroImagePath, mediaUrls)
                    : (hero?.image ?? null)
              }
              first={section === firstHero}
            />
          ) : section.type === "hero" ? (
            <section
              className={`catalog-hero ${site.heroImagePath || hero?.image || section.videoPath ? "has-photo" : ""}`}
              key={section.id}
              data-edit={`section:${section.id}`}
            >
              <div className="catalog-hero-copy">
                <BlockLabel section={section} fallback={site.name} />
                <h1>{headingText(section)}</h1>
                {section.text && <p>{section.text}</p>}
                <div className="catalog-hero-actions">
                  <BlockLink
                    className="catalog-button"
                    href={blockHref(section.button?.target, ctx) ?? (site.mode === "spotlight" && hero ? hero.href : `${base}/shop`)}
                  >
                    {section.button?.label || (site.mode === "spotlight" ? "Shop now" : "Shop the collection")}
                    <ArrowRight size={18} />
                  </BlockLink>
                  {section.link ? <BlockTextLink section={section} ctx={ctx} /> : site.mode === "catalog" && site.collections[0] && (
                    <Link className="catalog-link" href={`${base}/collections/${site.collections[0].slug}`}>
                      {site.collections[0].name}
                    </Link>
                  )}
                </div>
              </div>
              <div className="catalog-hero-media">
                {section.videoPath ? (
                  <SiteVideo
                    src={mediaUrls[siteMediaSrc(section.videoPath)] ?? siteMediaSrc(section.videoPath)}
                    poster={
                      site.heroImagePath
                        ? (mediaUrls[siteMediaSrc(site.heroImagePath)] ?? siteMediaSrc(site.heroImagePath))
                        : (hero?.image ?? null)
                    }
                  />
                ) : site.heroImagePath || hero?.image ? (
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
                    sizes="(max-width:600px) 92vw, 50vw"
                    preload
                    unoptimized={preview}
                  />
                ) : (
                  <div className="catalog-hero-placeholder">
                    <ShoppingBag size={84} strokeWidth={0.6} />
                    <span>{preview ? "Your imagery takes center stage here." : site.name}</span>
                  </div>
                )}
                {hero && site.mode === "spotlight" && (
                  <Link className="catalog-hero-caption" href={hero.href}>
                    {hero.name}
                    <ArrowUpRight size={17} />
                  </Link>
                )}
              </div>
            </section>
          ) : section.type === "collections" ? (
            site.collections.length > 0 && (
              <section className="catalog-section" key={section.id} data-edit={`section:${section.id}`}>
                <div className="catalog-section-title">
                  <div>
                    <BlockLabel section={section} />
                    <h2>{headingText(section)}</h2>
                    {section.text && <p>{section.text}</p>}
                  </div>
                </div>
                <div className="catalog-collections">
                  {site.collections.map((c) => {
                    const inside = products.filter((p) => c.productIds.includes(p.id));
                    const own = c.imagePath ? (mediaUrls[siteMediaSrc(c.imagePath)] ?? siteMediaSrc(c.imagePath)) : null;
                    const photo = own ?? inside.find((p) => p.image)?.image;
                    return (
                      <Link key={c.id} href={`${base}/collections/${c.slug}`}>
                        <div>
                          {photo ? (
                            <Image
                              src={photo}
                              alt=""
                              width={600}
                              height={750}
                              sizes="(max-width:600px) 70vw, 30vw"
                              unoptimized={preview}
                            />
                          ) : (
                            <Package size={40} strokeWidth={1} />
                          )}
                          <span className="catalog-collection-label">
                            <strong>{c.name}</strong>
                            <small>
                              {inside.length} {inside.length === 1 ? "product" : "products"}
                            </small>
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </section>
            )
          ) : section.type === "products" ? (
            <section className="catalog-section" key={section.id} id={page ? undefined : "products"} data-edit={`section:${section.id}`}>
              <div className="catalog-section-title">
                <div>
                  <BlockLabel section={section} />
                  <h2>{headingText(section)}</h2>
                  {section.text && <p>{section.text}</p>}
                </div>
                {site.mode === "catalog" && !section.button && (
                  <Link className="catalog-link" href={`${base}/shop`}>
                    View all
                    <ArrowRight size={16} />
                  </Link>
                )}
              </div>
              {section.layout === "simple" ? (
                <SimpleProducts products={shelf(section)} preview={preview} />
              ) : (
              <div className="catalog-grid">
                {shelf(section)
                  .slice(0, site.mode === "spotlight" ? 1 : 12)
                  .map((p) => (
                    <ProductCard key={p.id} product={p} preview={preview} />
                  ))}
              </div>
              )}
              {section.button && featured.length > 0 && (
                <div className="catalog-block-actions">
                  <BlockLink className="catalog-button" href={blockHref(section.button.target, ctx) ?? `${base}/shop`}>
                    {section.button.label}
                    <ArrowRight size={18} />
                  </BlockLink>
                </div>
              )}
              {!featured.length && (
                <div className="catalog-empty">
                  <Package size={34} />
                  <h3>{preview ? "Your first product belongs here." : "Something good is taking shape."}</h3>
                  <p>{preview ? "Add a product to see your store come to life." : "Visit again soon for our newest products."}</p>
                </div>
              )}
            </section>
          ) : section.type === "values" ? (
            <section className="catalog-values" key={section.id} data-edit={`section:${section.id}`}>
              <BlockLabel section={section} />
              {section.title && <h2>{headingText(section)}</h2>}
              <ul>
                {section.text
                  .split("\n")
                  .map((line) => line.trim())
                  .filter(Boolean)
                  .slice(0, 6)
                  .map((line, i) => (
                    <li key={i}>
                      <Check size={18} aria-hidden="true" />
                      {line}
                    </li>
                  ))}
              </ul>
            </section>
          ) : section.type === "banner" ? (
            <section className={`catalog-banner${section.imagePath || section.videoPath ? " has-photo" : ""}`} key={section.id} data-edit={`section:${section.id}`}>
              {section.videoPath ? (
                <SiteVideo
                  className="catalog-banner-photo"
                  src={mediaUrls[siteMediaSrc(section.videoPath)] ?? siteMediaSrc(section.videoPath)}
                  poster={section.imagePath ? (mediaUrls[siteMediaSrc(section.imagePath)] ?? siteMediaSrc(section.imagePath)) : null}
                />
              ) : section.imagePath && (
                <Image
                  className="catalog-banner-photo"
                  src={mediaUrls[siteMediaSrc(section.imagePath)] ?? siteMediaSrc(section.imagePath)}
                  alt=""
                  fill
                  sizes="100vw"
                  unoptimized={preview}
                />
              )}
              <div>
                <BlockLabel section={section} />
                <h2>{headingText(section)}</h2>
                {section.text && <p>{section.text}</p>}
                <BlockTextLink section={section} ctx={ctx} />
              </div>
              <BlockLink
                className="catalog-button"
                href={blockHref(section.button?.target, ctx) ?? (site.mode === "spotlight" && hero ? hero.href : `${base}/shop`)}
              >
                {section.button?.label || "Shop now"}
                <ArrowRight size={18} />
              </BlockLink>
            </section>
          ) : section.type === "newsletter" ? (
            <section className="catalog-newsletter" key={section.id} data-edit={`section:${section.id}`}>
              <div>
                <BlockLabel section={section} />
                <h2>{section.title ? headingText(section) : "Join our newsletter"}</h2>
                {section.text && <p>{section.text}</p>}
              </div>
              <NewsletterForm shopName={site.name} preview={preview} note={section.note} iconField={section.align === "center"} />
            </section>
          ) : section.type === "quote" && section.review ? (
            <ReviewQuote key={section.id} section={section} ctx={ctx} />
          ) : section.type === "quote" ? (
            !section.title.trim() ? (
              preview ? (
                <figure className="catalog-quote is-empty" key={section.id} data-edit={`section:${section.id}`}>
                  <Quote size={34} aria-hidden="true" />
                  <blockquote>Click here to choose a buyer&apos;s review, or paste something a real customer said about you.</blockquote>
                  <figcaption>This block stays hidden until you do.</figcaption>
                </figure>
              ) : null
            ) : (
              <figure className="catalog-quote" key={section.id} data-edit={`section:${section.id}`}>
                <Quote size={34} aria-hidden="true" />
                <blockquote>{section.title}</blockquote>
                {section.text && <figcaption>{section.text}</figcaption>}
              </figure>
            )
          ) : !section.text.trim() ? (
            preview ? (
              <section className="catalog-story catalog-section is-empty" key={section.id} data-edit={`section:${section.id}`}>
                <BlockLabel section={section} fallback="Our story" />
                <h2>{headingText(section)}</h2>
                <p>Click here to write a few lines about who you are. This block stays hidden until you do.</p>
              </section>
            ) : null
          ) : section.layout === "editorial" ? (
            <section className={`catalog-story catalog-section is-editorial${section.imagePath ? "" : " no-photo"}`} key={section.id} data-edit={`section:${section.id}`}>
              <div className="catalog-story-copy">
                <div className="catalog-story-intro">
                  <BlockLabel section={section} fallback={storyLabel} />
                  {section.title && <h2>{headingText(section)}</h2>}
                </div>
                <p>{section.text}</p>
                {section.button && (
                  <BlockLink className="catalog-story-link" href={blockHref(section.button.target, ctx) ?? `${base}/shop`}>
                    {/* The arrow is drawn here, so one typed into the label isn't shown twice. */}
                    {section.button.label.replace(/\s*(→|->)\s*$/, "")}
                    <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
                  </BlockLink>
                )}
                <BlockTextLink section={section} ctx={ctx} />
              </div>
              {section.imagePath && (
                <div className="catalog-story-photo">
                  <Image
                    src={mediaUrls[siteMediaSrc(section.imagePath)] ?? siteMediaSrc(section.imagePath)}
                    alt=""
                    width={880}
                    height={1028}
                    sizes="(max-width:760px) 92vw, 440px"
                    unoptimized={preview}
                  />
                </div>
              )}
            </section>
          ) : (
            <section className={`catalog-story catalog-section${section.imagePath ? " has-photo" : ""}`} key={section.id} data-edit={`section:${section.id}`}>
              {section.imagePath ? (
                <>
                  <div className="catalog-story-photo">
                    <Image
                      src={mediaUrls[siteMediaSrc(section.imagePath)] ?? siteMediaSrc(section.imagePath)}
                      alt=""
                      width={900}
                      height={1100}
                      sizes="(max-width:760px) 92vw, 45vw"
                      unoptimized={preview}
                    />
                  </div>
                  <div className="catalog-story-copy">
                    <BlockLabel section={section} fallback={storyLabel} />
                    <h2>{headingText(section)}</h2>
                    <p>{section.text}</p>
                    {section.button && (
                      <BlockLink className="catalog-button" href={blockHref(section.button.target, ctx) ?? `${base}/shop`}>
                        {section.button.label}
                        <ArrowRight size={18} />
                      </BlockLink>
                    )}
                    <BlockTextLink section={section} ctx={ctx} />
                  </div>
                </>
              ) : (
                <>
                  <BlockLabel section={section} fallback={storyLabel} />
                  {(section.title || !page) && <h2>{headingText(section)}</h2>}
                  <p>{section.text}</p>
                  <BlockTextLink section={section} ctx={ctx} />
                </>
              )}
            </section>
          )}
          </BlockFrame>
          </Fragment>
        ))}
    </>
  );
}

const SORTS = [
  ["featured", "Featured"],
  ["new", "Newest"],
  ["low", "Price: low to high"],
  ["high", "Price: high to low"],
  ["name", "Name: A to Z"],
] as const;
/**
 * The sort control: a themed menu instead of a native select, whose option list is drawn by the
 * operating system and ignores the store's look. Behaves like a listbox for keyboard and screen readers.
 */
function SortMenu({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false),
    [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null),
    button = useRef<HTMLButtonElement>(null),
    list = useRef<HTMLUListElement>(null);
  const id = useId();
  const selected = Math.max(0, SORTS.findIndex(([v]) => v === value));
  useEffect(() => {
    if (!open) return;
    list.current?.focus();
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const show = (index = selected) => {
    setActive(index);
    setOpen(true);
  };
  const pick = (index: number) => {
    onChange(SORTS[index][0]);
    setOpen(false);
    button.current?.focus();
  };
  return (
    <div className="catalog-sort" ref={root}>
      <button
        ref={button}
        type="button"
        className="catalog-sort-button"
        data-live=""
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`Sort products: ${SORTS[selected][1]}`}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            show(event.key === "ArrowUp" ? Math.max(0, selected - 1) : selected);
          }
        }}
      >
        <span className="catalog-sort-label">Sort</span>
        <span className="catalog-sort-value">{SORTS[selected][1]}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <ul
          ref={list}
          id={id}
          role="listbox"
          tabIndex={-1}
          aria-label="Sort products"
          aria-activedescendant={`${id}-${active}`}
          className="catalog-sort-list"
          data-live=""
          onKeyDown={(event) => {
            const last = SORTS.length - 1;
            const move = { ArrowDown: Math.min(last, active + 1), ArrowUp: Math.max(0, active - 1), Home: 0, End: last }[event.key];
            if (move !== undefined) {
              event.preventDefault();
              setActive(move);
            } else if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              pick(active);
            } else if (event.key === "Escape") {
              event.preventDefault();
              setOpen(false);
              button.current?.focus();
            } else if (event.key === "Tab") setOpen(false);
          }}
        >
          {SORTS.map(([v, label], index) => (
            <li
              key={v}
              id={`${id}-${index}`}
              role="option"
              aria-selected={index === selected}
              className={index === active ? "is-active" : undefined}
              onPointerEnter={() => setActive(index)}
              onClick={() => pick(index)}
            >
              {label}
              {index === selected && <Check size={16} aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
const STEPS = [1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000];
const whole = (amount: number, currency: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: amount % 100 ? 2 : 0 }).format(amount / 100);

/** Price bands that fit this catalogue: only bands that contain products are offered. */
function priceBands(products: SiteProduct[], currency: string) {
  const lows = products.map((p) => priceRange(p)?.low).filter((x): x is number => x != null);
  if (lows.length < 4) return [];
  const max = Math.max(...lows);
  const edges = STEPS.filter((s) => s < max).slice(-3);
  const bounds = [0, ...edges, Infinity];
  const bands = bounds.slice(0, -1).flatMap((low, i) => {
    const high = bounds[i + 1];
    const count = lows.filter((p) => p >= low && p < high).length;
    return count ? [{ id: `${low}-${high}`, low, high, count }] : [];
  });
  // The cheapest band reads "Under …": nothing is cheaper, so its lower edge says nothing.
  return bands.map((b, i) => ({
    ...b,
    low: i ? b.low : 0,
    label: !i && b.high !== Infinity
      ? `Under ${whole(b.high, currency)}`
      : b.high === Infinity
        ? `${whole(b.low, currency)} and over`
        : `${whole(b.low, currency)} – ${whole(b.high, currency)}`,
  }));
}

export function SiteShop({
  site,
  products: suppliedProducts,
  collection,
  preview = false,
  base = "",
  initialQuery = "",
}: {
  site: StoreSite;
  products: SiteProduct[];
  collection?: string;
  /** What a shopper was searching for when they chose to see every result. */
  initialQuery?: string;
  preview?: boolean;
  base?: string;
}) {
  const products = productsForSite(site, suppliedProducts);
  const saved = useSavedItems();
  const [query, setQuery] = useState(initialQuery),
    [sort, setSort] = useState("featured"),
    [bands, setBands] = useState<string[]>([]),
    [kind, setKind] = useState<"" | "physical" | "digital">(""),
    [onlySaved, setOnlySaved] = useState(false),
    [filtersOpen, setFiltersOpen] = useState(false),
    [limit, setLimit] = useState(24);
  const current = site.collections.find((c) => c.slug === collection);
  const scope = useMemo(
    () => (current ? products.filter((p) => current.productIds.includes(p.id)) : products),
    [products, current],
  );
  const currency = scope[0]?.currency ?? "usd";
  const priceOptions = priceBands(scope, currency);
  const kinds = new Set(scope.map((p) => p.kind));
  const order = new Map(site.featuredIds.map((id, i) => [id, i]));
  // On a collection page its own name would match everything, so names only count on the shop page.
  const list = searchProducts(scope, query, current ? [] : site.collections)
    .filter((p) => !kind || p.kind === kind)
    .filter((p) => !onlySaved || saved?.has(p.id))
    .filter((p) => {
      if (!bands.length) return true;
      const low = priceRange(p)?.low;
      return low != null && priceOptions.some((b) => bands.includes(b.id) && low >= b.low && low < b.high);
    })
    .toSorted((a, b) => {
      const pa = priceRange(a)?.low, pb = priceRange(b)?.low;
      if (sort === "low") return (pa ?? Infinity) - (pb ?? Infinity);
      if (sort === "high") return (pb ?? -1) - (pa ?? -1);
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "new") return scope.indexOf(b) - scope.indexOf(a);
      return (order.get(a.id) ?? 1e6) - (order.get(b.id) ?? 1e6);
    });
  const active = bands.length + (kind ? 1 : 0) + (onlySaved ? 1 : 0);
  const reset = () => {
    setBands([]);
    setKind("");
    setOnlySaved(false);
    setLimit(24);
  };
  const toggleBand = (id: string) => {
    setBands((b) => (b.includes(id) ? b.filter((x) => x !== id) : [...b, id]));
    setLimit(24);
  };
  const hasFilters = priceOptions.length > 1 || kinds.size > 1 || !!saved;
  const groups = (where: string) => (
    <>
      {priceOptions.length > 1 && (
        <fieldset className="catalog-filter-group">
          <legend>Price</legend>
          {priceOptions.map((b) => (
            <label key={b.id} className="catalog-check">
              <input type="checkbox" checked={bands.includes(b.id)} onChange={() => toggleBand(b.id)} />
              <span>{b.label}</span>
              <small>{b.count}</small>
            </label>
          ))}
        </fieldset>
      )}
      {kinds.size > 1 && (
        <fieldset className="catalog-filter-group">
          <legend>Type</legend>
          {(
            [
              ["", "Everything"],
              ["physical", "Shipped to you"],
              ["digital", "Digital downloads"],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="catalog-check is-radio">
              <input type="radio" name={`kind-${where}`} checked={kind === value} onChange={() => setKind(value)} />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
      )}
      {saved && (
        <fieldset className="catalog-filter-group">
          <legend>Saved</legend>
          <label className="catalog-check">
            <input type="checkbox" checked={onlySaved} onChange={() => setOnlySaved(!onlySaved)} />
            <span>Only saved items</span>
            <small>{scope.filter((p) => saved.has(p.id)).length}</small>
          </label>
        </fieldset>
      )}
    </>
  );
  const chips = [
    ...priceOptions.filter((b) => bands.includes(b.id)).map((b) => ({ label: b.label, clear: () => toggleBand(b.id) })),
    ...(kind ? [{ label: kind === "digital" ? "Digital downloads" : "Shipped to you", clear: () => setKind("") }] : []),
    ...(onlySaved ? [{ label: "Saved", clear: () => setOnlySaved(false) }] : []),
  ];
  return (
    <main className="catalog-shop">
      <header className="catalog-shop-head">
        <span className="catalog-eyebrow">{site.name}</span>
        <h1>{current?.name ?? "All products"}</h1>
        {current?.description && <p>{current.description}</p>}
      </header>
      {site.collections.length > 0 && site.mode === "catalog" && (
        <nav className="catalog-tabs" aria-label="Collections">
          <Link href={`${base}/shop`} aria-current={!current ? "page" : undefined}>
            All
          </Link>
          {site.collections.map((c) => (
            <Link key={c.id} href={`${base}/collections/${c.slug}`} aria-current={c.id === current?.id ? "page" : undefined}>
              {c.name}
            </Link>
          ))}
        </nav>
      )}
      <div className="catalog-shop-toolbar">
        <label className="catalog-search">
          <Search size={17} />
          <input
            type="search"
            placeholder="Search products"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(24);
            }}
            aria-label="Search products"
          />
        </label>
        {hasFilters && <button type="button" className="catalog-filter-button" data-live="" onClick={() => setFiltersOpen(true)}>
          <SlidersHorizontal size={16} />
          Filters{active ? ` (${active})` : ""}
        </button>}
        <span className="catalog-count-label" aria-live="polite">
          {list.length} {list.length === 1 ? "product" : "products"}
        </span>
        <SortMenu value={sort} onChange={setSort} />
      </div>
      {chips.length > 0 && (
        <div className="catalog-chips">
          {chips.map((chip) => (
            <button key={chip.label} type="button" onClick={chip.clear}>
              {chip.label}
              <X size={13} aria-label="Remove filter" />
            </button>
          ))}
          <button type="button" className="catalog-text-button" onClick={reset}>
            Clear all
          </button>
        </div>
      )}
      <div className="catalog-shop-body" data-filters={hasFilters}>
        {hasFilters && <aside className="catalog-filters" aria-label="Filters">
          {groups("side")}
        </aside>}
        <div>
          <div className="catalog-grid">
            {list.slice(0, limit).map((p, i) => (
              <ProductCard key={p.id} product={p} preview={preview} priority={i === 0 ? "high" : i < 4 ? "eager" : undefined} />
            ))}
          </div>
          {!list.length && (
            <div className="catalog-empty">
              <Search size={30} />
              <h2>No products match.</h2>
              <p>Try another search, or clear the filters to see everything.</p>
              {(active > 0 || query) && (
                <button
                  type="button"
                  className="catalog-button"
                  onClick={() => {
                    reset();
                    setQuery("");
                  }}
                >
                  Clear search and filters
                </button>
              )}
            </div>
          )}
          {list.length > limit && (
            <div className="catalog-load-more">
              <p>
                Showing {limit} of {list.length}
              </p>
              <button type="button" className="catalog-button is-outline" onClick={() => setLimit(limit + 24)}>
                Show more
              </button>
            </div>
          )}
        </div>
      </div>
      <Drawer
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filters"
        side="left"
        footer={
          <div className="catalog-drawer-actions">
            <button type="button" className="catalog-button is-outline" onClick={reset} disabled={!active}>
              Clear
            </button>
            <button type="button" className="catalog-button" onClick={() => setFiltersOpen(false)}>
              Show {list.length} {list.length === 1 ? "result" : "results"}
            </button>
          </div>
        }
      >
        {groups("drawer")}
        {!priceOptions.length && kinds.size < 2 && !saved && (
          <p className="catalog-muted">There are no filters for these products yet.</p>
        )}
      </Drawer>
    </main>
  );
}
