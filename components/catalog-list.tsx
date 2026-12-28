import Link from "next/link";
import { ArrowUpRight, Eye, PencilLine } from "lucide-react";
import type { CatalogProduct } from "@/lib/catalog.types";
import { formatMoney } from "@/lib/store-config";
import { THEME_TOKENS, type ThemeId } from "@/lib/store-themes";
import { productPageHref } from "@/lib/product-links";
import { DuplicateStoreButton } from "@/components/duplicate-store-button";
import { CatalogArtwork } from "@/components/catalog-artwork";
import { parseStorePage } from "@/lib/store-page";
import { storefrontMediaBase } from "@/lib/storefront";
import { Button } from "@/components/ui/button";
import { DeleteStoreButton } from "@/components/delete-store-button";

export function artwork(product: CatalogProduct): string | null {
  if (product.kind !== "physical") return product.cover_path ? `/api/products/${encodeURIComponent(product.id)}/cover/${product.revision}` : null;
  try {
    const page = parseStorePage(product.page, product.store_id, product.id);
    const hero = page.sections.find(section => section.type === "hero" && section.enabled);
    const image = hero?.type === "hero" ? hero.data.media.find(item => item.kind === "image") : undefined;
    return image ? storefrontMediaBase() + image.path : null;
  } catch { return null; }
}

/**
 * The catalog cards of /admin/products (digital) and /admin/stores (physical). `prices` holds each physical
 * store's lowest active variant price; digital products carry their own.
 */
export function CatalogList({ products, prices, details }: {
  products: CatalogProduct[]; prices?: Map<string, number>;
  /** On the all-products list: each product’s type and where it sells. */
  details?: Map<string, { type: "digital" | "physical" | "pod"; typeLabel: string; placeName: string; hidden?: boolean }>;
}) {
  return <div className="catalog-list">{products.map((product) => {
    const physical = product.kind === "physical";
    const lowest = prices?.get(product.id);
    const price = physical ? (lowest === undefined ? "No price yet" : `from ${formatMoney(lowest, product.currency)}`)
      : product.price_amount === null ? "Price not set" : formatMoney(product.price_amount, product.currency);
    const detail = details?.get(product.id);
    const standalone = !product.storefront_id;
    const theme = product.brand?.look ? " · Custom look" : product.theme && product.theme in THEME_TOKENS ? ` · ${THEME_TOKENS[product.theme as ThemeId].label}` : "";
    return <article className="catalog-row catalog-card" key={product.id}>
      <CatalogArtwork src={artwork(product)} physical={physical} />
      <div className="catalog-card-body">
        <div className="catalog-card-meta">
          <span className="catalog-tags">
            <span className={`badge ${details?.get(product.id)?.hidden ? "draft" : product.status}`}>{details?.get(product.id)?.hidden ? "Hidden" : product.status === "published" ? (physical ? "Live" : "Published") : "Draft"}</span>
            {detail && <span className={`catalog-type is-${detail.type}`}>{detail.typeLabel}</span>}
          </span>
          <strong className="catalog-price">{price}</strong>
        </div>
        <div className="catalog-name">
          <Link href={`/admin/products/${product.id}`}>{product.name}</Link>
          <span>{detail ? `${detail.placeName}${standalone ? ` · ${physical ? "/s/" : "/p/"}${product.slug}` : ""}` : physical ? `/s/${product.slug}${theme}` : `/p/${product.slug}`}</span>
        </div>
        <div className="catalog-actions">
          <Button nativeButton={false} render={<Link href={`/admin/products/${product.id}`}/>} className="catalog-action catalog-edit"><PencilLine size={15} aria-hidden="true" /> Edit</Button>
          <Button nativeButton={false} variant="outline" className="catalog-action" render={<a href={productPageHref(product)} target="_blank" rel="noopener noreferrer"/>}
            aria-label={`${product.status === "published" ? "View" : "Preview"} the page for ${product.name} in a new tab`}>
            {product.status === "published" ? <>View <ArrowUpRight size={14} aria-hidden="true" /></> : <>Preview <Eye size={14} aria-hidden="true" /></>}
          </Button>
          {physical && standalone && <DuplicateStoreButton id={product.id} name={product.name} />}
          {physical && standalone && <DeleteStoreButton id={product.id} name={product.name} revision={product.revision}/>}
        </div>
      </div>
    </article>;
  })}</div>;
}
