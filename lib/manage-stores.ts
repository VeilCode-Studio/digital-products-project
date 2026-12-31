import "server-only";
import { shopState, type ShopState } from "./shop-state";
import { getStorefrontRecord } from "./storefronts";
import { sendStockAlerts, waitingForStock } from "./stock-alerts";
import { randomUUID } from "node:crypto";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { formatMoney, STORE_ID } from "./store-config";
import { getCatalogProduct, getStore, listProducts } from "./catalog";
import { assertStorefrontProductTarget } from "./storefronts";
import { requireCatalogFeature } from "./platform-features";
import {
  mediaPrefix,
  parseStorePage,
  starterStorePage,
  storePageReadiness,
  StorePageError,
  type StorePage,
} from "./store-page";
import {
  BrandError,
  parseBrand,
  THEMES,
  type Brand,
  type ThemeId,
} from "./store-themes";
import { PoliciesError, policyProblemText, storeReadinessProblems } from "./store-policies";
import { differingDetails, isOwnKey, mergeDetails, trueClaims, type OwnKey, type StoreDetails } from "./store-details";
import { effectiveRule, shippedBySupplier, storeDetailsFor } from "./storefront-details";
import { isUsRule, type UsRule } from "./shipping-countries";
import {
  isUuid,
  MAX_PROFILES_PER_SAVE,
  MAX_SLUG,
  parseShippingProfile,
  parseVariants,
  policiesForSave,
  SLUG_PATTERN,
  storeImagePath,
  StoreInputError,
  type ProfileInput,
  type RateInput,
  type VariantInput,
} from "./store-input";
import {
  findPoster,
  formatBytes,
  isGeneratedPoster,
  mediaExtension,
  mediaKind,
  mediaUploadProblem,
  posterPathFor,
  sniffMedia,
  STORE_MEDIA_TYPES,
  type StoreMediaExtension,
  type StoreMediaFile,
} from "./store-media";
import { storefrontMediaBase } from "./storefront";
import { pixelsWithServerEvents } from "./tiktok";
import { saveTypedCosts, withoutCosts } from "./variant-costs";
import { freeShippingGoals } from "./delivery-terms";
import { metaPixelsWithServerEvents } from "./meta";
import { paymentContext } from "./payment-connections";
import type {
  CatalogProduct,
  ProductVariant,
  ShippingProfile,
  ShippingRate,
  StorePreviewDraft,
} from "./catalog.types";

// The admin editor for physical single-product stores. Every value is validated here before it is
// written; a save goes through one database transaction (save_physical_store), so the product and
// its variants never disagree.

const BUCKET = "storefront";
/** Store product ids are UUIDs (older demo stores use readable ids). */
const PRODUCT_ID = /^[a-z0-9][a-z0-9-]{0,99}$/;

export type StoreEditorProfile = ProfileInput & {
  usedBy: { id: string; name: string }[];
};
export type StoreEditorData = {
  product: {
    /** The workspace: its store pages live under its own path (lib/storefront-paths.ts). */
    storeId?: string;
    storefrontId?: string | null;
    id: string;
    slug: string;
    name: string;
    tagline: string;
    status: "draft" | "published";
    revision: number;
    theme: ThemeId;
    brand: Brand;
    page: StorePage;
    policies: Record<string, unknown>;
    shippingProfileId: string | null;
    /** What this product sets itself; the rest follows its storefront's details (lib/store-details.ts). */
    ownDetails?: OwnKey[];
    /** Who pays US delivery; null follows the account's setting. */
    usShipping?: UsRule | null;
  };
  /** The storefront's details, entered once. Null for a single-product store. */
  storeDetails?: StoreDetails | null;
  /** Whether shoppers can open it, which for a storefront product also depends on its storefront. */
  shop: ShopState;
  /** The account's own delivery rule, used where nothing else is chosen. */
  accountRule?: UsRule;
  /** Set when the saved page could not be read; the editor shows it and saving replaces the page. */
  pageProblem: string | null;
  /** A storefront product's orders use the workspace's support email when its own brand has none. */
  sharedSupportEmail: string | null;
  variants: VariantInput[];
  /** The storefront's live free-shipping amount, in cents: from there the store pays US delivery. */
  freeShippingFrom?: number | null;
  /** Shoppers waiting on each sold-out option (Back-in-stock alerts app), by variant id. */
  waiting: Record<string, number>;
  profiles: StoreEditorProfile[];
  media: StoreMediaFile[];
  mediaBase: string;
  /** TikTok pixels with a server access token configured, so purchases are also sent from the server. */
  tiktokServerPixels: string[];
  /** The same for Meta pixels (Conversions API). */
  metaServerPixels: string[];
  /** Products the Related products section can suggest: the same storefront's, or the other standalone stores'. */
  relatedChoices: { id: string; name: string; kind: "digital" | "physical"; published: boolean; price: string | null }[];
};

const conflict = () =>
  new HttpError(
    409,
    "This store was changed in another tab or window. Reload to get the latest version, then make your change again.",
  );

async function loadPhysical(id: unknown, storeId: string) {
  if (typeof id !== "string" || !PRODUCT_ID.test(id))
    throw new HttpError(404, "This store doesn't exist.");
  const product = (await getCatalogProduct(
    id,
    storeId,
  )) as CatalogProduct | null;
  if (!product || product.kind !== "physical")
    throw new HttpError(404, "This store doesn't exist.");
  await requireCatalogFeature(product.storefront_id);
  return product;
}

function mediaFolder(productId: string, storeId: string) {
  return `${mediaPrefix(storeId, productId)}media/`;
}
function validMediaPath(path: unknown, folder: string): path is string {
  return (
    typeof path === "string" &&
    path.length <= 300 &&
    path.startsWith(folder) &&
    /^[A-Za-z0-9/_.-]+$/.test(path) &&
    !path.includes("..") &&
    !path.slice(folder.length).includes("/") &&
    mediaExtension(path) !== null
  );
}

export async function listStoreMedia(
  productId: string,
  storeId = STORE_ID,
): Promise<StoreMediaFile[]> {
  const folder = mediaFolder(productId, storeId);
  const { data, error } = await getSupabase()
    .storage.from(BUCKET)
    .list(folder.slice(0, -1), {
      limit: 1000,
      sortBy: { column: "created_at", order: "desc" },
    });
  if (error) throw new Error("Could not list store media");
  const files = (data ?? []).filter(
    (file) => file.id && mediaExtension(file.name),
  );
  const paths = new Set(files.map((file) => folder + file.name));
  return files
    .filter((file) => !isGeneratedPoster(file.name))
    .map((file) => {
      const path = folder + file.name;
      const kind = STORE_MEDIA_TYPES[mediaExtension(file.name)!].kind;
      return {
        path,
        kind,
        size: Number(file.metadata?.size ?? 0),
        createdAt: file.created_at ?? "",
        poster: kind === "video" ? findPoster(path, paths) : null,
      };
    });
}

/** Every other product in the same catalog, with its lowest price, for the Related products picker. */
async function relatedProductChoices(product: { id: string; storefront_id?: string | null }, storeId: string): Promise<StoreEditorData["relatedChoices"]> {
  const [all, prices] = await Promise.all([
    listProducts(false, undefined, storeId),
    getSupabase().from("product_variants").select("product_id, price_amount").eq("store_id", storeId).eq("active", true),
  ]);
  if (prices.error) throw new Error("Could not load the store editor");
  const lowest = new Map<string, number>();
  for (const row of prices.data ?? []) lowest.set(row.product_id, Math.min(row.price_amount, lowest.get(row.product_id) ?? Infinity));
  return all
    .filter((other) => other.id !== product.id && (other.storefront_id ?? null) === (product.storefront_id ?? null))
    .map((other) => {
      const amount = other.kind === "digital" ? other.price_amount : lowest.get(other.id) ?? null;
      return { id: other.id, name: other.name, kind: other.kind, published: other.status === "published", price: amount === null ? null : formatMoney(amount, other.currency) };
    });
}

/** The workspace's support email, which a storefront product falls back on (its orders are the storefront's). */
async function sharedSupportEmail(product: { storefront_id?: string | null }, storeId: string) {
  if (!product.storefront_id) return null;
  return (await getStore(storeId)).support_email?.trim() || null;
}

export async function loadStoreEditor(
  id: string,
  storeId = STORE_ID,
): Promise<StoreEditorData> {
  const product = await loadPhysical(id, storeId);
  const db = getSupabase();
  const [variants, profiles, rates, products, media, related] = await Promise.all([
    db
      .from("product_variants")
      .select("*")
      .eq("store_id", storeId)
      .eq("product_id", product.id)
      .order("position"),
    db
      .from("shipping_profiles")
      .select("*")
      .eq("store_id", storeId)
      .order("created_at"),
    db
      .from("shipping_rates")
      .select("*")
      .eq("store_id", storeId)
      .order("position"),
    db
      .from("products")
      .select("id, name, shipping_profile_id")
      .eq("store_id", storeId)
      .eq("kind", "physical"),
    listStoreMedia(product.id, storeId),
    relatedProductChoices(product, storeId),
  ]);
  if (variants.error || profiles.error || rates.error || products.error)
    throw new Error("Could not load the store editor");

  let page: StorePage;
  let pageProblem: string | null = null;
  try {
    page = parseStorePage(product.page, storeId, product.id);
  } catch (error) {
    const raw = product.page as Partial<StorePage> | null;
    page =
      raw && Array.isArray(raw.sections)
        ? { version: 1, sections: raw.sections }
        : starterStorePage();
    pageProblem =
      error instanceof StorePageError
        ? error.message
        : "The saved page could not be read.";
  }
  let brand: Brand;
  try {
    brand = parseBrand(product.brand, storeId, product.id);
  } catch {
    brand = {
      name: "",
      logoPath: null,
      accent: null,
      supportEmail: null,
      tiktokPixelId: null,
      metaPixelId: null,
    };
  }
  const users = (products.data ?? []) as Pick<
    CatalogProduct,
    "id" | "name" | "shipping_profile_id"
  >[];
  const allRates = (rates.data ?? []) as ShippingRate[];
  const [storeDetails, workspace, front] = await Promise.all([
    storeDetailsFor(storeId, product.storefront_id), getStore(storeId),
    product.storefront_id ? getStorefrontRecord(storeId, product.storefront_id).catch(() => null) : null,
  ]);

  return {
    storeDetails,
    shop: shopState(product, front),
    accountRule: effectiveRule(workspace?.shipping_settings, null),
    product: {
      id: product.id,
      storeId,
      storefrontId: product.storefront_id,
      slug: product.slug,
      name: product.name,
      tagline: product.tagline,
      status: product.status,
      revision: product.revision,
      theme: (THEMES as readonly string[]).includes(product.theme ?? "")
        ? (product.theme as ThemeId)
        : "clean-minimal",
      brand,
      page,
      policies: product.policies ?? {},
      shippingProfileId: product.shipping_profile_id,
      ownDetails: (product.own_details ?? []).filter(isOwnKey),
      usShipping: product.us_shipping ?? null,
    },
    pageProblem,
    sharedSupportEmail: await sharedSupportEmail(product, storeId),
    waiting: await waitingForStock(product.id, storeId),
    variants: ((variants.data ?? []) as ProductVariant[]).map((variant) => ({
      id: variant.id,
      options: variant.options ?? {},
      sku: variant.sku,
      price_amount: variant.price_amount,
      compare_at_amount: variant.compare_at_amount,
      stock: variant.stock ?? null,
      stock_seen: variant.stock ?? null,
      image_path: variant.image_path,
      active: variant.active,
      supplier_url: variant.supplier_url,
      supplier_sku: variant.supplier_sku,
      unit_cost: variant.unit_cost ?? null,
      unit_cost_seen: variant.unit_cost ?? null,
      supplier_shipping: variant.supplier_shipping ?? null,
      supplier_shipping_seen: variant.supplier_shipping ?? null,
      cost_source: variant.cost_source ?? null,
    })),
    freeShippingFrom: product.storefront_id ? (await freeShippingGoals(storeId, [product])).get(product.id) ?? null : null,
    profiles: ((profiles.data ?? []) as ShippingProfile[]).map((profile) => ({
      id: profile.id,
      name: profile.name,
      rates: allRates
        .filter((rate) => rate.profile_id === profile.id)
        .map(
          (rate): RateInput => ({
            id: rate.id,
            market: rate.market,
            name: rate.name,
            amount: rate.amount,
            currency: rate.currency,
            min_days: rate.min_days,
            max_days: rate.max_days,
            active: rate.active,
          }),
        ),
      usedBy: users
        .filter(
          (user) =>
            user.shipping_profile_id === profile.id && user.id !== product.id,
        )
        .map((user) => ({ id: user.id, name: user.name })),
    })),
    media,
    mediaBase: storefrontMediaBase(),
    tiktokServerPixels: storeId === STORE_ID ? pixelsWithServerEvents() : [],
    metaServerPixels: storeId === STORE_ID ? metaPixelsWithServerEvents() : [],
    relatedChoices: related,
  };
}

function requiredText(value: unknown, max: number, label: string) {
  const text =
    typeof value === "string"
      ? value.replace(/[\u0000-\u001F\u007F]/g, " ").trim()
      : "";
  if (!text) throw new HttpError(400, `${label} is required.`);
  if (text.length > max)
    throw new HttpError(400, `${label} must be ${max} characters or fewer.`);
  return text;
}
function storeSlug(value: unknown) {
  const slug = typeof value === "string" ? value.trim() : "";
  if (!slug || slug.length > MAX_SLUG || !SLUG_PATTERN.test(slug)) {
    throw new HttpError(
      400,
      `The store URL can use lowercase letters, numbers and single hyphens, up to ${MAX_SLUG} characters.`,
    );
  }
  return slug;
}

/** Creates a draft store from the starter page; the owner then completes it in the editor. */
export async function createStore(
  raw: Record<string, unknown>,
  storeId = STORE_ID,
) {
  const name = requiredText(raw.name, 120, "Product name");
  const slug = storeSlug(raw.slug);
  const theme = (THEMES as readonly string[]).includes(raw.theme as string)
    ? (raw.theme as ThemeId)
    : "clean-minimal";
  const id = randomUUID();
  const storefrontId = await assertStorefrontProductTarget(
    storeId,
    raw.storefrontId,
  );
  let brand: Brand;
  try {
    brand = parseBrand(
      { name: name.slice(0, 40).trim(), look: raw.look },
      storeId,
      id,
    );
  } catch (error) {
    if (error instanceof BrandError) throw new HttpError(400, error.message);
    throw error;
  }
  // A storefront product starts with its storefront's details, and promises only what they keep.
  const details = await storeDetailsFor(storeId, storefrontId);
  const { error } = await getSupabase().from("products").insert({
    id,
    store_id: storeId,
    storefront_id: storefrontId,
    slug,
    name,
    kind: "physical",
    status: "draft",
    currency: "usd",
    theme,
    brand,
    page: starterStorePage(details ? trueClaims(details.policies, details.shipping) : []),
    policies: details ? mergeDetails({}, details.policies, [], today()) : {},
    us_shipping: details?.shipping ?? null,
    ...(raw.supplied === true ? {} : { shipping_profile_id: details?.shippingProfileId ?? null }),
  });
  if (error) {
    throw error.code === "23505"
      ? new HttpError(409, "That store URL is already in use. Choose another.")
      : new HttpError(500, "Could not create the store. Please try again.");
  }
  return { id };
}

const today = () => new Date().toISOString().slice(0, 10);

/** Take a product store offline while retaining past orders and their original assets. */
export async function deleteStoreProduct(
  raw: Record<string, unknown>,
  storeId = STORE_ID,
) {
  const product = await loadPhysical(raw.id, storeId);
  if (!Number.isSafeInteger(raw.revision) || raw.revision !== product.revision)
    throw conflict();
  if (raw.confirm_name !== product.name)
    throw new HttpError(400, "Type the store name to confirm deletion.");
  const { data, error } = await getSupabase().rpc("delete_store_product", {
    p_store_id: storeId,
    p_product_id: product.id,
    p_revision: product.revision,
    p_confirm_name: product.name,
  });
  if (error || data !== true)
    throw new HttpError(
      error?.code === "PT409" ? 409 : error?.code === "PT404" ? 404 : 503,
      error?.code === "PT409"
        ? "This store changed. Reload before deleting."
        : "The store could not be deleted. Please try again.",
    );
  return { id: product.id, deleted: true };
}

/**
 * Copies a store into a new draft to test another product or angle: page, brand, policies, shipping
 * profile and variants, with every media file copied into the new store's own folder.
 */
export async function duplicateStore(
  raw: Record<string, unknown>,
  storeId = STORE_ID,
) {
  const source = await loadPhysical(raw.id, storeId);
  const db = getSupabase();
  const id = randomUUID();
  const from = mediaPrefix(storeId, source.id);
  const to = mediaPrefix(storeId, id);

  const { data: variants, error: variantError } = await db
    .from("product_variants")
    .select("*")
    .eq("store_id", storeId)
    .eq("product_id", source.id)
    .order("position");
  if (variantError) throw new Error("Could not load variants");

  // Every file in the media library, plus anything the store uses outside it (a logo).
  const storage = db.storage.from(BUCKET);
  const { data: listed, error: listError } = await storage.list(
    mediaFolder(source.id, storeId).slice(0, -1),
    { limit: 1000 },
  );
  if (listError)
    throw new HttpError(
      503,
      "Could not read the store's media. Please try again.",
    );
  const files = new Set(
    ((listed ?? []) as { id: string | null; name: string }[])
      .filter((file) => file.id && mediaExtension(file.name))
      .map((file) => mediaFolder(source.id, storeId) + file.name),
  );
  // The prefix is "<store uuid>/<product id>/": letters, digits, hyphens and slashes, none special in a pattern.
  const used =
    JSON.stringify([source.page, source.brand, variants]).match(
      new RegExp(`${from}[A-Za-z0-9/_.-]+`, "g"),
    ) ?? [];
  for (const path of used) if (!path.includes("..")) files.add(path);
  for (const path of files) {
    const { error } = await storage.copy(path, to + path.slice(from.length));
    // A file the store points at but that is already gone is skipped; anything else stops the copy.
    if (error && !/not.?found/i.test(error.message ?? ""))
      throw new HttpError(
        503,
        "Could not copy the store's media. Please try again.",
      );
  }
  const moved = <T>(value: T): T =>
    JSON.parse(
      JSON.stringify(value ?? null)
        .split(from)
        .join(to),
    );

  const base = `${source.slug.slice(0, MAX_SLUG - 8)}-copy`;
  const { data: taken, error: slugError } = await db
    .from("products")
    .select("slug")
    .eq("store_id", storeId);
  if (slugError) throw new Error("Could not check store URLs");
  const slugs = new Set(
    ((taken ?? []) as { slug: string }[]).map((row) => row.slug),
  );
  let slug = base;
  for (let n = 2; slugs.has(slug); n++) slug = `${base}-${n}`;

  const { error } = await db.from("products").insert({
    id,
    store_id: storeId,
    storefront_id: source.storefront_id ?? null,
    slug,
    name: `${source.name.slice(0, 112)} (copy)`,
    tagline: source.tagline,
    kind: "physical",
    status: "draft",
    currency: source.currency,
    theme: source.theme,
    brand: moved(source.brand),
    // A copy has its own address, so Google's verification for the original stays behind.
    page: withoutGoogleCode(moved(source.page)),
    policies: source.policies ?? {},
    own_details: source.own_details ?? [],
    us_shipping: source.us_shipping ?? null,
    shipping_profile_id: source.shipping_profile_id,
  });
  if (error)
    throw error.code === "23505"
      ? new HttpError(
          409,
          "That store URL is already in use. Please try again.",
        )
      : new HttpError(500, "Could not copy the store. Please try again.");
  const copies = ((variants ?? []) as ProductVariant[]).map((variant) => ({
    id: randomUUID(),
    store_id: storeId,
    product_id: id,
    position: variant.position,
    options: variant.options,
    sku: variant.sku,
    price_amount: variant.price_amount,
    compare_at_amount: variant.compare_at_amount,
    image_path: moved(variant.image_path),
    active: variant.active,
    supplier_url: variant.supplier_url,
    supplier_sku: variant.supplier_sku,
    // The copy is bought from the same place, so it costs the same.
    unit_cost: variant.unit_cost ?? null,
    supplier_shipping: variant.supplier_shipping ?? null,
    cost_source: variant.cost_source ?? null,
    cost_updated_at: variant.cost_updated_at ?? null,
    supplier_checked_at: variant.supplier_checked_at ?? null,
    supplier_price_seen: variant.supplier_price_seen ?? null,
  }));
  if (copies.length) {
    const { error: copyError } = await db
      .from("product_variants")
      .insert(copies as never);
    if (copyError) {
      await db.from("products").delete().eq("store_id", storeId).eq("id", id);
      throw new HttpError(
        500,
        "Could not copy the store's variants. Please try again.",
      );
    }
  }
  return { id, slug };
}

export async function saveStore(
  raw: Record<string, unknown>,
  storeId = STORE_ID,
  /** `checkOnly` runs every check and saves nothing. */
  { checkOnly = false }: { checkOnly?: boolean } = {},
) {
  const product = await loadPhysical(raw.id, storeId);
  const revision = raw.revision;
  if (
    typeof revision !== "number" ||
    !Number.isInteger(revision) ||
    revision < 0
  )
    throw new HttpError(400, "Reload the editor and try again.");
  if (product.revision !== revision) throw conflict();
  const status =
    raw.status === "published"
      ? "published"
      : raw.status === "draft"
        ? "draft"
        : null;
  if (!status) throw new HttpError(400, "Choose draft or published.");
  const publishing = status === "published";
  if (publishing) await (await import("./billing-access")).requireSellingAccess(storeId);

  const name = requiredText(raw.name, 120, "Product name");
  const slug = storeSlug(raw.slug);
  const tagline =
    typeof raw.tagline === "string"
      ? raw.tagline.replace(/[\u0000-\u001F\u007F]/g, " ").trim()
      : "";
  if (tagline.length > 200)
    throw new HttpError(400, "The tagline must be 200 characters or fewer.");
  if (!(THEMES as readonly string[]).includes(raw.theme as string))
    throw new HttpError(400, "Choose a theme.");
  const theme = raw.theme as ThemeId;

  let brand: Brand,
    page: StorePage,
    variants: VariantInput[],
    profiles: ProfileInput[],
    policies: Record<string, unknown>;
  const details = await storeDetailsFor(storeId, product.storefront_id);
  let own: OwnKey[] = [];
  let usShipping: UsRule | null;
  try {
    brand = parseBrand(raw.brand, storeId, product.id);
    brand.logoPath = storeImagePath(
      brand.logoPath,
      storeId,
      product.id,
      "Logo",
    );
    if (brand.faviconPath)
      brand.faviconPath = storeImagePath(brand.faviconPath, storeId, product.id, "Tab icon");
    page = parseStorePage(raw.page, storeId, product.id);
    if (page.google?.category) (await import("./google-listings")).requireGoogleCategory(page.google);
    variants = parseVariants(raw.variants, storeId, product.id);
    const submitted = raw.profiles ?? [];
    if (!Array.isArray(submitted) || submitted.length > MAX_PROFILES_PER_SAVE)
      throw new StoreInputError("Too many shipping profiles in one save.");
    profiles = submitted.map(parseShippingProfile);
    const asked = isUsRule(raw.usShipping) ? raw.usShipping : raw.usShipping === null ? null : product.us_shipping ?? null;
    if (details) {
      // The editor says which details are this product's own. Anything else that saves a product (an assistant,
      // an approved suggestion) keeps its choices, and a value that differs from the storefront's becomes its own.
      own = Array.isArray(raw.ownDetails) ? [...new Set(raw.ownDetails.filter(isOwnKey))]
        : [...new Set<OwnKey>([...(product.own_details ?? []).filter(isOwnKey),
          ...differingDetails(policiesForSave(raw.policies, product.policies, today(), false), details.policies),
          ...(asked !== details.shipping && asked !== (product.us_shipping ?? null) ? ["shipping" as const] : [])])];
    }
    usShipping = details && !own.includes("shipping") ? details.shipping : asked;
    const typed = raw.policies && typeof raw.policies === "object" ? raw.policies as Record<string, unknown> : {};
    policies = policiesForSave(
      details ? { ...typed, ...Object.fromEntries(Object.entries(details.policies).filter(([key]) => !own.includes(key as OwnKey))) } : typed,
      product.policies,
      today(),
      publishing,
    );
    // Adding or removing a pixel changes what the privacy policy says, so it changes its date too.
    const previous = product.brand as {
      tiktokPixelId?: unknown;
      metaPixelId?: unknown;
    };
    const pixelsChanged =
      brand.tiktokPixelId !== (previous.tiktokPixelId ?? null) ||
      brand.metaPixelId !== (previous.metaPixelId ?? null);
    if (pixelsChanged && "version" in policies)
      policies = { ...policies, updatedAt: today() };
  } catch (error) {
    if (
      error instanceof StoreInputError ||
      error instanceof StorePageError ||
      error instanceof BrandError
    )
      throw new HttpError(400, error.message);
    if (error instanceof PoliciesError)
      throw new HttpError(400, policyProblemText(error));
    throw error;
  }

  const db = getSupabase();
  let shippingProfileId =
    raw.shippingProfileId === null || raw.shippingProfileId === undefined
      ? null
      : isUuid(raw.shippingProfileId)
        ? raw.shippingProfileId.toLowerCase()
        : null;
  if (raw.shippingProfileId && !shippingProfileId)
    throw new HttpError(400, "Choose a shipping profile.");
  // Something the merchant ships themselves takes the storefront's delivery option when it has none of its own.
  if (!shippingProfileId && details?.shippingProfileId && variants.some((variant) => !shippedBySupplier(variant))) shippingProfileId = details.shippingProfileId;
  const { data: existing, error: profileError } = await db
    .from("shipping_profiles")
    .select("id")
    .eq("store_id", storeId);
  if (profileError) throw new Error("Could not load shipping profiles");
  const known = new Set([
    ...((existing ?? []) as { id: string }[]).map((profile) => profile.id),
    ...profiles.map((profile) => profile.id),
  ]);
  if (shippingProfileId && !known.has(shippingProfileId))
    throw new HttpError(400, "Choose a shipping profile.");

  if (publishing) {
    const chosen = profiles.find((profile) => profile.id === shippingProfileId);
    let usRates = chosen
      ? chosen.rates.filter((rate) => rate.market === "US" && rate.active)
          .length
      : 0;
    if (!chosen && shippingProfileId) {
      const { data, error } = await db
        .from("shipping_rates")
        .select("id")
        .eq("store_id", storeId)
        .eq("profile_id", shippingProfileId)
        .eq("market", "US")
        .eq("active", true);
      if (error) throw new Error("Could not load shipping rates");
      usRates = (data ?? []).length;
    }
    const problems = storeReadinessProblems({
      pageProblems: storePageReadiness(page, variants.some((variant) => variant.active && !!variant.image_path)),
      activeVariants: variants.filter((variant) => variant.active).length,
      usRates,
      supportEmail: brand.supportEmail || (await sharedSupportEmail(product, storeId)),
      policies,
    });
    if (problems.length)
      throw new HttpError(400, `Before publishing: ${problems.join(" ")}`);
    if (storeId !== STORE_ID) await paymentContext(storeId);
  }

  if (checkOnly) return { revision, slug, status, policies, alerted: 0 };

  for (const profile of profiles) {
    const { error } = await db.rpc("save_shipping_profile", {
      p_store_id: storeId,
      p_profile_id: profile.id,
      p_name: profile.name,
      p_rates: profile.rates,
    });
    if (error) {
      throw error.code === "42501"
        ? new HttpError(
            409,
            "A shipping profile was changed elsewhere. Reload the editor.",
          )
        : new HttpError(
            500,
            "Could not save shipping. Your changes are still in the editor; please try again.",
          );
    }
  }

  const { data, error } = await db.rpc("save_physical_store", {
    p_store_id: storeId,
    p_product_id: product.id,
    p_revision: revision,
    p_product: {
      name,
      slug,
      tagline,
      status,
      theme,
      brand,
      page,
      policies,
      shipping_profile_id: shippingProfileId,
      own_details: own,
      us_shipping: usShipping,
    },
    p_variants: variants.map(withoutCosts),
  });
  if (error) {
    if (error.code === "PT409") throw conflict();
    if (error.code === "23505")
      throw new HttpError(
        409,
        "That store URL is already in use. Choose another.",
      );
    if (error.code === "23514")
      throw new HttpError(
        400,
        "The store isn't complete enough to publish yet. Check the Publish tab.",
      );
    if (error.code === "42501")
      throw new HttpError(
        409,
        "A variant was changed elsewhere. Reload the editor.",
      );
    throw new HttpError(
      500,
      "Could not save the store. Your changes are still in the editor; please try again.",
    );
  }
  // Back-in-stock alerts app: shoppers waiting on an option that has stock again hear about it now.
  const [alerted, costsSaved] = await Promise.all([sendStockAlerts(product.id, storeId), saveTypedCosts(storeId, product.id, variants)]);
  return { revision: data as number, slug, status, policies, alerted, ...(costsSaved ? {} : { costsNotSaved: true }) };
}

/**
 * Keeps the editor's unsaved draft for the owner's live preview (/s/<slug>?preview=1&draft=1). It is
 * validated exactly like a save, but only the preview reads it: the saved store, checkout and visitors
 * are untouched.
 */
export async function saveStorePreview(
  raw: Record<string, unknown>,
  storeId = STORE_ID,
) {
  const product = await loadPhysical(raw.id, storeId);
  const name =
    typeof raw.name === "string" && raw.name.trim()
      ? raw.name
          .replace(/[\u0000-\u001F\u007F]/g, " ")
          .trim()
          .slice(0, 120)
      : product.name;
  const tagline =
    typeof raw.tagline === "string"
      ? raw.tagline
          .replace(/[\u0000-\u001F\u007F]/g, " ")
          .trim()
          .slice(0, 200)
      : "";
  const theme = (THEMES as readonly string[]).includes(raw.theme as string)
    ? (raw.theme as ThemeId)
    : (product.theme as ThemeId);
  let preview: StorePreviewDraft;
  try {
    const brand = parseBrand(raw.brand, storeId, product.id);
    brand.logoPath = storeImagePath(
      brand.logoPath,
      storeId,
      product.id,
      "Logo",
    );
    if (brand.faviconPath)
      brand.faviconPath = storeImagePath(brand.faviconPath, storeId, product.id, "Tab icon");
    const page = parseStorePage(raw.page, storeId, product.id);
    const variants = parseVariants(raw.variants, storeId, product.id).filter(
      (variant) => variant.active,
    );
    preview = {
      name,
      tagline,
      theme,
      brand,
      page,
      variants: variants.map((variant) => ({
        id: variant.id,
        options: variant.options,
        price_amount: variant.price_amount,
        compare_at_amount: variant.compare_at_amount,
        image_path: variant.image_path,
        // The preview shows "Sold out" and "Only 3 left" from the count being typed.
        stock: variant.stock,
      })),
    };
  } catch (error) {
    if (
      error instanceof StoreInputError ||
      error instanceof StorePageError ||
      error instanceof BrandError
    )
      throw new HttpError(400, error.message);
    throw error;
  }
  const { error } = await getSupabase()
    .from("products")
    .update({
      preview_draft: preview,
      preview_updated_at: new Date().toISOString(),
    })
    .eq("store_id", storeId)
    .eq("id", product.id);
  if (error) throw new HttpError(503, "Could not update the preview.");
  return { ok: true };
}

// ── Media ─────────────────────────────────────────────────────────────────────────────────────

/** A signed URL for one new file in this store's media folder; the browser uploads it directly. */
export async function prepareStoreMedia(
  raw: Record<string, unknown>,
  storeId = STORE_ID,
) {
  const product = await loadPhysical(raw.productId, storeId);
  const filename =
    typeof raw.filename === "string" ? raw.filename.slice(0, 255) : "";
  const size =
    typeof raw.size === "number" && Number.isSafeInteger(raw.size)
      ? raw.size
      : 0;
  const problem = mediaUploadProblem(filename, size);
  if (problem) throw new HttpError(400, problem);
  const extension = mediaExtension(filename)!;
  const folder = mediaFolder(product.id, storeId);
  let path = `${folder}${randomUUID()}.${extension}`;
  const poster = raw.posterFor !== undefined && raw.posterFor !== null;
  if (poster) {
    if (
      !validMediaPath(raw.posterFor, folder) ||
      mediaKind(raw.posterFor) !== "video" ||
      !["webp", "jpg", "png"].includes(extension)
    ) {
      throw new HttpError(400, "Invalid video poster.");
    }
    path = posterPathFor(raw.posterFor, extension as "webp" | "jpg" | "png");
  }
  const { data, error } = await getSupabase()
    .storage.from(BUCKET)
    .createSignedUploadUrl(path, { upsert: poster });
  if (error || !data)
    throw new HttpError(503, "Could not prepare the upload. Please try again.");
  return {
    signedUrl: data.signedUrl,
    path,
    contentType: STORE_MEDIA_TYPES[extension].contentType,
  };
}

async function firstBytes(url: string, count = 64) {
  const response = await fetch(url, {
    headers: { Range: `bytes=0-${count - 1}` },
    cache: "no-store",
  });
  if (!response.ok || !response.body)
    throw new HttpError(
      503,
      "Could not check the uploaded file. Please try again.",
    );
  const reader = response.body.getReader();
  const bytes = new Uint8Array(count);
  let length = 0;
  while (length < count) {
    const { done, value } = await reader.read();
    if (done) break;
    const part = value.subarray(0, count - length);
    bytes.set(part, length);
    length += part.length;
  }
  await reader.cancel().catch(() => {});
  return bytes.subarray(0, length);
}

/** Verifies an upload arrived intact and is the type its name says; removes it if not. */
export async function confirmStoreMedia(
  raw: Record<string, unknown>,
  storeId = STORE_ID,
): Promise<StoreMediaFile> {
  const product = await loadPhysical(raw.productId, storeId);
  const path = raw.path;
  if (!validMediaPath(path, mediaFolder(product.id, storeId)))
    throw new HttpError(400, "Invalid media file.");
  const extension = mediaExtension(path)!;
  const type = STORE_MEDIA_TYPES[extension];
  const storage = getSupabase().storage.from(BUCKET);
  const { data: info, error } = await storage.info(path);
  if (error || !info)
    throw new HttpError(400, "The upload didn't arrive. Please try again.");
  const size = Number(info.size);
  const reject = async (message: string) => {
    await storage.remove([path]);
    return new HttpError(400, message);
  };
  if (!size || size > type.maxBytes || info.contentType !== type.contentType)
    throw await reject(
      "The upload didn't match the file you chose. Please try again.",
    );
  if (!sniffMedia(await firstBytes(storefrontMediaBase() + path), extension)) {
    throw await reject(
      `That file isn't a real ${extension.toUpperCase()} ${type.kind}. Export it again and retry.`,
    );
  }
  return {
    path,
    kind: type.kind,
    size,
    createdAt: new Date().toISOString(),
    poster: null,
  };
}

/** Detects a store media type from a file's first bytes, so a mislabelled download can't sneak in. */
export function detectStoreMedia(
  bytes: Uint8Array,
): StoreMediaExtension | null {
  return (
    (Object.keys(STORE_MEDIA_TYPES) as StoreMediaExtension[]).find(
      (extension) => sniffMedia(bytes, extension),
    ) ?? null
  );
}

/**
 * Saves a file an assistant sent (lib/mcp) into a store's media folder, after the same type and size
 * checks the editor's uploads get. Returns the path to use in the page or variants.
 */
export async function importStoreMediaBytes(
  productId: string,
  bytes: Uint8Array,
  storeId = STORE_ID,
): Promise<StoreMediaFile & { url: string }> {
  const product = await loadPhysical(productId, storeId);
  return saveStoreMediaBytes(product.id, bytes, storeId);
}

/** Stages media for a server-generated product ID before the product transaction runs. */
export async function saveStoreMediaBytes(productId: string, bytes: Uint8Array, storeId: string): Promise<StoreMediaFile & { url: string }> {
  const extension = detectStoreMedia(bytes.subarray(0, 64));
  if (!extension)
    throw new HttpError(
      400,
      "That file isn't a PNG, JPG, WebP, AVIF or GIF image, or an MP4 or WebM video.",
    );
  const type = STORE_MEDIA_TYPES[extension];
  if (!bytes.length || bytes.length > type.maxBytes)
    throw new HttpError(
      400,
      `That ${type.kind} is too large. The limit is ${formatBytes(type.maxBytes)}.`,
    );
  const path = `${mediaFolder(productId, storeId)}${randomUUID()}.${extension}`;
  const { error } = await getSupabase()
    .storage.from(BUCKET)
    .upload(path, bytes, {
      contentType: type.contentType,
      // Every upload gets a new random name, so browsers and the image optimiser may keep it.
      cacheControl: "31536000",
      upsert: false,
    });
  if (error)
    throw new HttpError(503, "Could not save the file. Please try again.");
  return {
    path,
    kind: type.kind,
    size: bytes.length,
    createdAt: new Date().toISOString(),
    poster: null,
    url: storefrontMediaBase() + path,
  };
}

/** Deletes an unused file (and a video's generated poster). Files used by the saved store are kept. */
export async function deleteStoreMedia(
  raw: Record<string, unknown>,
  storeId = STORE_ID,
) {
  const product = await loadPhysical(raw.productId, storeId);
  const path = raw.path;
  if (!validMediaPath(path, mediaFolder(product.id, storeId)))
    throw new HttpError(400, "Invalid media file.");
  const { data: variants, error } = await getSupabase()
    .from("product_variants")
    .select("image_path")
    .eq("store_id", storeId)
    .eq("product_id", product.id);
  if (error) throw new Error("Could not load variants");
  const used =
    JSON.stringify([product.page, product.brand]).includes(
      JSON.stringify(path),
    ) ||
    ((variants ?? []) as Pick<ProductVariant, "image_path">[]).some(
      (variant) => variant.image_path === path,
    );
  if (used)
    throw new HttpError(
      409,
      "This file is used by the saved store. Remove it from the page or variants and save first.",
    );
  const targets =
    mediaKind(path) === "video"
      ? [
          path,
          ...(["webp", "jpg", "png"] as const).map((extension) =>
            posterPathFor(path, extension),
          ),
        ]
      : [path];
  const { error: removeError } = await getSupabase()
    .storage.from(BUCKET)
    .remove(targets);
  if (removeError)
    throw new HttpError(503, "Could not delete the file. Please try again.");
  return { ok: true };
}

function withoutGoogleCode(page: Record<string, unknown> | null) {
  if (!page || !("googleVerification" in page)) return page;
  const copy = { ...page };
  delete copy.googleVerification;
  return copy;
}
