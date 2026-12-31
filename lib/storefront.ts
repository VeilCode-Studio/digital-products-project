import "server-only";
import { lowStock, soldOut } from "./stock";
import { getSupabase } from "./supabase";
import { getEnv } from "./env";
import { STORE_ID } from "./store-config";
import { ownerUser } from "./auth";
import { workspaceForUser } from "./workspace";
import { STORE_UUID } from "./storefront-paths";
import { parseStorePage, type StorePage } from "./store-page";
import { parseBrand, THEMES, type ThemeId } from "./store-themes";
import { parseStorePolicies, type StorePolicies } from "./store-policies";
import { deliveryOptions, ruleRates, usPrices, type DeliveryOptions } from "./shipping-countries";
import { cjPidFromUrl } from "./cj";
import { printfulVariantId } from "./printful-shared";
import type {
  CatalogProduct,
  ProductVariant,
  ShippingRate,
} from "./catalog.types";

// Everything a /s/<slug> page needs, reduced to what is safe to send to a browser.
// Supplier links, supplier SKUs and internal ids never leave the server.

export type PublicVariant = {
  id: string;
  options: Record<string, string>;
  label: string;
  price: number;
  compareAt: number | null;
  image: string | null;
  /** Counted stock ran out (lib/stock.ts): shown, but can't be bought. */
  soldOut?: boolean;
  /** How many are left when it's running low; absent otherwise, so exact counts stay private. */
  left?: number;
};
export type PublicOption = { name: string; values: string[] };
export type PublicShipping = {
  name: string;
  amount: number;
  minDays: number;
  maxDays: number;
};
export type Storefront = {
  product: {
    id: string;
    store_id?: string;
    storefront_id?: string | null;
    slug: string;
    name: string;
    tagline: string;
    description: string;
    currency: string;
    draft: boolean;
  };
  theme: ThemeId;
  brand: {
    name: string;
    logo: string | null;
    accent: string | null;
    supportEmail: string | null;
    tiktokPixelId: string | null;
    metaPixelId: string | null;
    look?: import("./store-site").SiteLook | null;
  };
  page: StorePage;
  variants: PublicVariant[];
  options: PublicOption[];
  shipping: PublicShipping[];
  /** The countries delivered to (lib/shipping-countries.ts); the United States when left out. */
  delivery?: DeliveryOptions;
  /** Null until the owner completes them; checkout refuses a store without policies. */
  policies: StorePolicies | null;
  /** Base URL of the public storefront bucket; media paths are validated, so they can be appended. */
  mediaBase: string;
};

/** Whether a supplier prices this option's delivery in a store with live US prices, as lib/shipping-quote.ts decides it. */
export const supplierShips = (variant: Pick<ProductVariant, "supplier_sku" | "supplier_url">) =>
  !!printfulVariantId(variant.supplier_sku) || !!cjPidFromUrl(variant.supplier_url);

/** Colour first, then size, then any other option, so pickers read naturally. */
function optionRank(name: string) {
  const key = name.toLowerCase();
  if (key === "color" || key === "colour") return 0;
  if (key === "size") return 1;
  return 2;
}

export function variantLabel(
  options: Record<string, string>,
  order?: string[],
) {
  const names =
    order ??
    Object.keys(options).sort(
      (a, b) => optionRank(a) - optionRank(b) || a.localeCompare(b),
    );
  return names
    .map((name) => options[name])
    .filter(Boolean)
    .join(" / ");
}

export function publicOptions(
  variants: Pick<ProductVariant, "options">[],
): PublicOption[] {
  const values = new Map<string, string[]>();
  for (const variant of variants) {
    for (const [name, value] of Object.entries(variant.options ?? {})) {
      if (typeof value !== "string" || !value) continue;
      const list = values.get(name) ?? [];
      if (!list.includes(value)) list.push(value);
      values.set(name, list);
    }
  }
  return [...values.entries()]
    .sort(([a], [b]) => optionRank(a) - optionRank(b) || a.localeCompare(b))
    .map(([name, list]) => ({ name, values: list }));
}

/** A published physical store as the studio homepage lists it. */
export type StoreCard = {
  slug: string;
  name: string;
  tagline: string;
  brand: string;
  currency: string;
  image: { url: string; alt: string } | null;
  /** Lowest active variant price, in minor units. */
  fromPrice: number;
};

/**
 * Published stores for the homepage: brand, the first hero image and the lowest price. Stores whose page
 * or brand fails validation, or that have nothing for sale, are left out rather than shown half-built.
 */
export async function listStoreCards(): Promise<StoreCard[]> {
  const db = getSupabase();
  const { data, error } = await db
    .from("products")
    .select("*")
    .eq("store_id", STORE_ID)
    .is("storefront_id", null)
    .eq("kind", "physical")
    .eq("status", "published")
    .order("sort_order")
    .order("created_at", { ascending: false });
  if (error) throw new Error("Could not load stores");
  const products = (data ?? []) as CatalogProduct[];
  if (!products.length) return [];
  const { data: variants, error: variantError } = await db
    .from("product_variants")
    .select("product_id, price_amount")
    .eq("store_id", STORE_ID)
    .eq("active", true);
  if (variantError) throw new Error("Could not load stores");
  const mediaBase = storefrontMediaBase();
  return products.flatMap((product): StoreCard[] => {
    const prices = (
      (variants ?? []) as Pick<ProductVariant, "product_id" | "price_amount">[]
    )
      .filter((variant) => variant.product_id === product.id)
      .map((variant) => variant.price_amount);
    if (!prices.length) return [];
    try {
      const page = parseStorePage(product.page, product.store_id, product.id);
      const brand = parseBrand(product.brand, product.store_id, product.id);
      const hero = page.sections.find(
        (section) => section.type === "hero" && section.enabled,
      );
      const image =
        hero?.type === "hero"
          ? hero.data.media.find((item) => item.kind === "image")
          : undefined;
      return [
        {
          slug: product.slug,
          name: product.name,
          tagline: product.tagline,
          brand: brand.name || product.name,
          currency: product.currency,
          fromPrice: Math.min(...prices),
          image: image
            ? { url: mediaBase + image.path, alt: image.alt || product.name }
            : null,
        },
      ];
    } catch {
      return [];
    }
  });
}

export function storefrontMediaBase() {
  return `${getEnv().SUPABASE_URL.replace(/\/+$/, "")}/storage/v1/object/public/storefront/`;
}

/** The editor's unsaved draft is shown for up to a day after its last change. */
const PREVIEW_DRAFT_MS = 86_400_000;

/**
 * Loads a physical store page. Drafts are only returned for `preview` requests from the signed-in owner,
 * and an unreadable page or brand is treated as not found rather than rendered half-validated. With
 * `unsaved`, the owner sees the editor's latest unsaved draft (validated again here) instead.
 */
export async function getStorefront(
  slug: string,
  {
    preview = false,
    unsaved = false,
    sharedStorefrontId,
  }: {
    preview?: boolean;
    unsaved?: boolean;
    /** A storefront whose shared draft preview link the caller has already checked: its drafts may show. */
    sharedStorefrontId?: string;
  } = {},
  storeId = STORE_ID,
): Promise<Storefront | null> {
  if (!/^[a-z0-9-]{1,80}$/.test(slug) || !STORE_UUID.test(storeId)) return null;
  const db = getSupabase();
  const { data: saved, error } = await db
    .from("products")
    .select("*")
    .eq("store_id", storeId)
    .eq("slug", slug)
    .eq("kind", "physical")
    .maybeSingle<CatalogProduct>();
  if (error) throw new Error("Could not load store");
  if (!saved) return null;
  const user = preview ? await ownerUser() : null;
  const owner = user && (await workspaceForUser(user.id)).storeId === storeId;
  const shared =
    !!sharedStorefrontId && saved.storefront_id === sharedStorefrontId;
  const draft = saved.status !== "published" || (unsaved && !!owner);
  if (saved.status !== "published" && !owner && !shared) return null;
  if (saved.deleted_at) return null;
  if (saved.storefront_id) {
    const { requireCatalogFeature } = await import("./platform-features");
    await requireCatalogFeature(saved.storefront_id);
  }
  const pending =
    unsaved &&
    owner &&
    saved.preview_draft &&
    saved.preview_updated_at &&
    Date.now() - Date.parse(saved.preview_updated_at) < PREVIEW_DRAFT_MS
      ? saved.preview_draft
      : null;
  const product: CatalogProduct = pending
    ? {
        ...saved,
        name: pending.name,
        tagline: pending.tagline,
        theme: pending.theme,
        brand: pending.brand,
        page: pending.page,
      }
    : saved;
  if (
    !product.page ||
    !product.theme ||
    !(THEMES as readonly string[]).includes(product.theme)
  )
    return null;

  let page: StorePage;
  let brand;
  try {
    page = parseStorePage(product.page, product.store_id, product.id);
    brand = parseBrand(product.brand, product.store_id, product.id);
  } catch (cause) {
    console.error("Store page failed validation", {
      productId: product.id,
      cause: cause instanceof Error ? cause.message : cause,
    });
    return null;
  }

  const [available, variantsResult, ratesResult] = await Promise.all([
    !owner && !shared && saved.storefront_id
      ? import("./catalog").then(({ productChannelAvailable }) => productChannelAvailable(saved))
      : true,
    db
      .from("product_variants")
      .select("*")
      .eq("store_id", storeId)
      .eq("product_id", product.id)
      .eq("active", true)
      .order("position"),
    product.shipping_profile_id
      ? db
          .from("shipping_rates")
          .select("*")
          .eq("store_id", storeId)
          .eq("profile_id", product.shipping_profile_id)
          .eq("market", "US")
          .eq("active", true)
          .order("position")
      : Promise.resolve({ data: [] as ShippingRate[], error: null }),
  ]);
  if (!available) return null;
  if (variantsResult.error || ratesResult.error)
    throw new Error("Could not load store");
  const rows = pending
    ? pending.variants.map((variant, position) => ({
        ...variant,
        store_id: storeId,
        product_id: product.id,
        position,
        sku: null,
        active: true,
        supplier_url: null,
        supplier_sku: null,
        created_at: "",
        updated_at: "",
      }))
    : ((variantsResult.data ?? []) as ProductVariant[]);
  const mediaBase = storefrontMediaBase();
  const options = publicOptions(rows);
  let policies: StorePolicies | null = null;
  try {
    policies = parseStorePolicies(product.policies);
  } catch {
    policies = null;
  }
  const order = options.map((option) => option.name);
  const delivery = deliveryOptions((await import("./catalog").then(({ getStore }) => getStore(storeId)).catch(() => null))?.shipping_settings, product.us_shipping);
  const rates = (ratesResult.data ?? []) as ShippingRate[];
  const liveUs = !!delivery.quotedUs && rows.length > 0 && rows.every(supplierShips);

  return {
    product: {
      id: product.id,
      store_id: product.store_id,
      storefront_id: product.storefront_id,
      slug: product.slug,
      name: product.name,
      tagline: product.tagline,
      description: product.description,
      currency: product.currency,
      draft,
    },
    theme: product.theme as ThemeId,
    brand: {
      name: brand.name || product.name,
      logo: brand.logoPath,
      accent: brand.accent,
      supportEmail: brand.supportEmail,
      // Storefront products use the storefront's pixels, loaded once by its layout (app/shops/[storeId]/layout.tsx).
      tiktokPixelId: product.storefront_id ? null : brand.tiktokPixelId,
      metaPixelId: product.storefront_id ? null : brand.metaPixelId,
      ...(brand.look ? { look: brand.look } : {}),
    },
    page,
    variants: rows.map((row) => ({
      id: row.id,
      options: row.options ?? {},
      label: variantLabel(row.options ?? {}, order),
      price: row.price_amount,
      compareAt: row.compare_at_amount,
      // An unsaved preview's rows carry the stock typed in the editor.
      ...(soldOut(row) ? { soldOut: true } : {}),
      ...(lowStock(row) !== null ? { left: lowStock(row)! } : {}),
      image:
        row.image_path &&
        row.image_path.startsWith(`${product.store_id}/${product.id}/`) &&
        /^[A-Za-z0-9/_.-]+$/.test(row.image_path) &&
        !row.image_path.includes("..")
          ? row.image_path
          : null,
    })),
    options,
    policies,
    delivery: { ...delivery, ...(liveUs ? { liveUs } : {}), us: { prices: usPrices(rates, product.us_shipping ?? (delivery.quotedUs ? "supplier" : "rates"), rows.some(supplierShips)) } },
    shipping: ruleRates(rates, product.us_shipping).map((rate) => ({
      name: rate.name,
      amount: rate.amount,
      minDays: rate.min_days,
      maxDays: rate.max_days,
    })),
    mediaBase,
  };
}
