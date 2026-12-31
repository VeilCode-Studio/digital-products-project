import { copyFor, usDestination } from "./shipping-copy";
import "server-only";
import { deploymentLabel, getEnv } from "./env";
import type { CatalogProduct } from "./catalog.types";
import type { Storefront } from "./storefront";
import type { PublicReview } from "./reviews";
import type { StorePolicies } from "./store-policies";
import { snippet } from "./seo-settings";

export { snippet };

// What search engines and link previews read: absolute URLs, and schema.org Product data that makes
// products eligible for Google's free listings. Only production is ever indexed (app/robots.ts).
// Only verified buyer reviews (lib/reviews.ts) become ratings in the markup. Owner-written testimonials
// stay out on purpose: Google treats a store's own testimonials as self-serving and can penalise them.

export const BRAND = "PodStore";

export const indexable = () => deploymentLabel() === "production";

/** The site's public origin, e.g. https://pod.veilcode.studio. */
export function siteOrigin() { return new URL(getEnv().APP_URL).origin; }
export const absolute = (path: string) => new URL(path, siteOrigin()).toString();

const money = (minor: number) => (minor / 100).toFixed(2);

export type Ratings = { reviews: PublicReview[]; count: number; average: number };

/** aggregateRating plus a few reviews, from verified buyers only; nothing when there are none. */
function ratingLd(all?: Ratings | null) {
  const reviews = (all?.reviews ?? []).filter((review) => review.verified);
  if (!reviews.length) return {};
  const ratings = { reviews, count: reviews.length, average: reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length };
  return {
    aggregateRating: { "@type": "AggregateRating", ratingValue: ratings.average.toFixed(1), reviewCount: ratings.count, bestRating: 5, worstRating: 1 },
    review: ratings.reviews.slice(0, 5).map((review) => ({
      "@type": "Review", reviewRating: { "@type": "Rating", ratingValue: review.rating, bestRating: 5 },
      author: { "@type": "Person", name: review.display_name }, datePublished: review.created_at.slice(0, 10),
      ...(review.title ? { name: review.title } : {}), ...(review.body ? { reviewBody: review.body } : {}),
    })),
  };
}
const IN_STOCK = "https://schema.org/InStock";

export function digitalProductLd(product: CatalogProduct, ratings?: Ratings | null, canonical?: string, brand = BRAND) {
  if (product.price_amount === null) return null;
  const url = canonical ?? absolute(`/p/${product.slug}`);
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.tagline || product.description.slice(0, 500) || undefined,
    image: product.cover_path ? [absolute(`/api/products/${encodeURIComponent(product.id)}/cover/${product.revision}`)] : undefined,
    sku: product.id,
    brand: { "@type": "Brand", name: brand },
    url,
    offers: {
      "@type": "Offer", url, price: money(product.price_amount), priceCurrency: product.currency.toUpperCase(),
      availability: IN_STOCK, itemCondition: "https://schema.org/NewCondition",
    },
    ...ratingLd(ratings),
  };
}

const days = (min: number, max: number) => ({ "@type": "QuantitativeValue", minValue: min, maxValue: max, unitCode: "DAY" });

/**
 * Shipping rates as Google's merchant listings read them: cost, destination and how long it takes
 * (processing plus transit). Checkout ships to the US market, so that's the destination.
 */
export function shippingDetailsLd(shipping: Storefront["shipping"], currency: string, policies: StorePolicies | null) {
  if (!shipping.length) return undefined;
  return shipping.map((rate) => ({
    "@type": "OfferShippingDetails",
    shippingLabel: rate.name || undefined,
    shippingRate: { "@type": "MonetaryAmount", value: money(rate.amount), currency },
    shippingDestination: { "@type": "DefinedRegion", addressCountry: "US" },
    deliveryTime: {
      "@type": "ShippingDeliveryTime",
      ...(policies ? { handlingTime: days(policies.processingDays.min, policies.processingDays.max) } : {}),
      transitTime: days(rate.minDays, rate.maxDays),
    },
  }));
}

/** The store's returns policy (lib/store-policies.ts), so Google can show the return window next to the price. */
export function returnPolicyLd(policies: StorePolicies | null) {
  if (!policies) return undefined;
  if (policies.returnWindowDays <= 0)
    return { "@type": "MerchantReturnPolicy", applicableCountry: "US", returnPolicyCategory: "https://schema.org/MerchantReturnNotPermitted" };
  return {
    "@type": "MerchantReturnPolicy",
    applicableCountry: "US",
    returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
    merchantReturnDays: policies.returnWindowDays,
    returnMethod: "https://schema.org/ReturnByMail",
    returnFees: policies.returnShippingPaidBy === "store" ? "https://schema.org/FreeReturn" : "https://schema.org/ReturnFeesCustomerResponsibility",
  };
}

export function physicalProductLd(store: Storefront, images: string[], ratings?: Ratings | null, canonical?: string) {
  if (!store.variants.length) return null;
  const url = canonical ?? absolute(`/s/${store.product.slug}`);
  const currency = store.product.currency.toUpperCase();
  // With live supplier prices the saved rates aren't what checkout charges, so Google isn't told them.
  const shippingDetails = store.delivery?.liveUs ? undefined : shippingDetailsLd(store.shipping ?? [], currency, store.policies ?? null);
  const returns = returnPolicyLd(store.policies ?? null);
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: store.product.name,
    description: (store.delivery ? copyFor(store.product.tagline ?? "", usDestination(store.delivery)) : store.product.tagline) || store.product.description.slice(0, 500) || undefined,
    image: images.length ? images : undefined,
    sku: store.product.id,
    brand: { "@type": "Brand", name: store.brand.name || BRAND },
    url,
    // One offer per variant, so Google can show the right price for each colour or size.
    offers: store.variants.map((variant) => ({
      "@type": "Offer", url, sku: variant.id,
      name: variant.label || undefined, price: money(variant.price), priceCurrency: currency,
      availability: IN_STOCK, itemCondition: "https://schema.org/NewCondition",
      ...(shippingDetails ? { shippingDetails } : {}),
      ...(returns ? { hasMerchantReturnPolicy: returns } : {}),
    })),
    ...ratingLd(ratings),
  };
}

/** "Home › Collection › Product": Google uses it to understand where a page sits in the store. */
export function breadcrumbLd(items: { name: string; url: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({ "@type": "ListItem", position: i + 1, name: item.name, item: item.url })),
  };
}

/**
 * A storefront's home page: the brand (name, logo, social profiles) and the site's name, which Google
 * shows above its results instead of the bare domain.
 */
export function storefrontLd(site: { name: string; description: string; social?: { url: string }[] }, url: string, logo: string | null) {
  const sameAs = (site.social ?? []).map((link) => link.url).filter((link) => /^https:\/\//.test(link));
  return [
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      name: site.name,
      url,
      ...(logo ? { logo } : {}),
      ...(site.description ? { description: snippet(site.description, 300) } : {}),
      ...(sameAs.length ? { sameAs } : {}),
    },
    { "@context": "https://schema.org", "@type": "WebSite", name: site.name, url },
  ];
}

export function organizationLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: BRAND,
    url: siteOrigin(),
    logo: absolute("/brand/podstore-mark.svg"),
  };
}
