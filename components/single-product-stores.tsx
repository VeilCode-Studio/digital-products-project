import Link from "next/link";
import { ArrowUpRight, Eye, Paintbrush, Plus, Store } from "lucide-react";
import type { CatalogProduct } from "@/lib/catalog.types";
import { productPath } from "@/lib/storefront-paths";
import { formatMoney } from "@/lib/store-config";
import { parseBrand, THEME_TOKENS, themeVariables, type Brand, type ThemeId } from "@/lib/store-themes";
import { artwork } from "@/components/catalog-list";
import { CatalogArtwork } from "@/components/catalog-artwork";
import { DuplicateStoreButton } from "@/components/duplicate-store-button";
import { DeleteStoreButton } from "@/components/delete-store-button";
import { Button } from "@/components/ui/button";

/** The store's own colours for its card, and the name of its look. */
function storeLook(product: CatalogProduct) {
  const theme: ThemeId = product.theme && Object.hasOwn(THEME_TOKENS, product.theme) ? (product.theme as ThemeId) : "clean-minimal";
  let brand: Pick<Brand, "accent" | "look"> = { accent: null };
  try {
    brand = parseBrand(product.brand, product.store_id, product.id);
  } catch {
    // Unreadable brand settings still leave a card in the theme's colours.
  }
  const colours = themeVariables(theme, brand);
  return {
    label: brand.look ? "Custom look" : THEME_TOKENS[theme].label,
    background: colours["--st-bg"],
    surface: colours["--st-surface"],
    text: colours["--st-text"],
    accent: colours["--st-accent"],
  };
}

function NewStoreLink() {
  return (
    <Button nativeButton={false} render={<Link href="/admin/products/new-store" />} className="button primary">
      <Plus size={17} aria-hidden="true" /> Create store
    </Button>
  );
}

/** The single-product stores page, on the same cards as Storefronts (styles: app/admin/site-builder.css). */
export function SingleProductStores({ stores, prices }: { stores: CatalogProduct[]; prices: Map<string, number> }) {
  return (
    <>
      <header className="admin-page-heading storefront-manager-heading">
        <div>
          <span className="eyebrow">ONE PRODUCT, ONE SITE</span>
          <h1>Single-product stores</h1>
          <p>Each product has its own site, look and address.</p>
        </div>
        <NewStoreLink />
      </header>
      <div className="storefront-manager-grid">
        {stores.map((product) => {
          const look = storeLook(product);
          const live = product.status === "published";
          const photo = artwork(product);
          const price = prices.get(product.id);
          const path = productPath(product);
          return (
            <article key={product.id} className="storefront-manager-card">
              <div className="storefront-miniature is-store" style={{ background: look.background, color: look.text }}>
                <span style={{ background: look.surface }}>
                  {photo && <CatalogArtwork src={photo} physical />}
                </span>
                <strong>{product.name}</strong>
                <i style={{ background: look.accent }} />
              </div>
              <div className="storefront-manager-copy">
                <span className="badge">
                  {live ? "Live" : "Draft"} · {look.label}
                </span>
                <h2>{product.name}</h2>
                <p>
                  {price === undefined ? "No price yet" : `From ${formatMoney(price, product.currency)}`} · /s/{product.slug}
                </p>
                <Button
                  nativeButton={false}
                  render={<Link href={`/admin/products/${product.id}`} />}
                  className="button primary"
                >
                  <Paintbrush size={16} aria-hidden="true" /> Open editor
                </Button>
                <div className="storefront-preview-action">
                  <Button
                    nativeButton={false}
                    variant="outline"
                    render={<a href={`${path}?preview=1`} target="_blank" rel="noopener noreferrer" />}
                  >
                    <Eye size={16} aria-hidden="true" /> Preview store
                  </Button>
                </div>
                <div className="single-store-manage">
                  <DuplicateStoreButton id={product.id} name={product.name} />
                  <DeleteStoreButton id={product.id} name={product.name} revision={product.revision} />
                </div>
                {live && (
                  <Link href={path} target="_blank">
                    Visit live store <ArrowUpRight size={14} aria-hidden="true" />
                  </Link>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {!stores.length && (
        <section className="workspace-panel empty-state">
          <Store size={34} />
          <h2>Your first single-product store starts here.</h2>
          <p>Give one product a site of its own, with its own look and address.</p>
          <NewStoreLink />
        </section>
      )}
    </>
  );
}
