import { findCompleteTheme, themePhotoUrl } from "./complete-themes";
import { applyTemplate, findTemplate } from "./site-templates";
import { themeSections } from "./theme-homepage";
import { siteMediaSrc, starterSite, type SiteProduct, type StoreSite } from "./store-site";

// A look at a complete theme before installing it: the same storefront the installer builds, with the
// theme's own photos served straight from public/themes/ instead of copied into a workspace. Every link
// stays inside the preview (themePreviewBase), so the shop, collections and product pages can be browsed.

export const themePreviewBase = (themeId: string) => `/theme-preview/${themeId}`;

export async function themePreview(themeId: string) {
  const theme = findCompleteTheme(themeId);
  const template = theme && findTemplate(theme.template);
  if (!theme || !template) return null;
  const mediaUrls: Record<string, string> = {};
  const photo = (file: string) => {
    const key = `theme-${theme.id}-${file}`;
    mediaUrls[siteMediaSrc(key)] = themePhotoUrl(theme, file);
    return key;
  };
  const productId = (key: string) => `${theme.id}-${key}`;
  const designed = applyTemplate({ ...starterSite(theme.storeName, "catalog", theme.description), description: theme.description }, template);
  const collections = theme.collections.map((collection) => ({
    id: `${theme.id}-${collection.photo}`,
    slug: collection.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
    name: collection.name,
    description: collection.description,
    productIds: collection.products.map(productId),
    imagePath: photo(collection.photo),
  }));
  const keys = new Set(theme.products.map((p) => p.key));
  const sections = await themeSections(theme, {
    photo,
    collection: (name) => collections.find((c) => c.name === name)?.id,
    product: (key) => (keys.has(key) ? productId(key) : undefined),
  });
  const site: StoreSite = {
    ...designed,
    heroImagePath: photo(theme.heroImage),
    productIds: theme.products.map((p) => productId(p.key)),
    featuredIds: theme.featured.map(productId),
    collections,
    sections,
    navigation: [{ label: "Shop all", target: "shop" }, ...collections.slice(0, 4).map((c) => ({ label: c.name, target: `collection:${c.id}` }))],
  };
  const products: SiteProduct[] = theme.products.map((product) => {
    const variants = (product.variants ?? [{ options: {}, price: product.price ?? 0 }]).map((variant, i) => ({
      id: `${productId(product.key)}-${i}`,
      label: Object.values(variant.options).join(" / ") || "Standard",
      price: variant.price,
      image: "photo" in variant && variant.photo ? themePhotoUrl(theme, variant.photo) : null,
    }));
    const images = product.photos.map((file) => themePhotoUrl(theme, file));
    return {
      id: productId(product.key),
      slug: product.key,
      href: `${themePreviewBase(theme.id)}/s/${product.key}`,
      name: product.name,
      tagline: product.tagline,
      description: product.description,
      kind: "physical",
      image: images[0],
      images,
      price: Math.min(...variants.map((v) => v.price)),
      currency: theme.currency,
      draft: false,
      variants,
    };
  });
  return { theme, site, products, mediaUrls };
}
