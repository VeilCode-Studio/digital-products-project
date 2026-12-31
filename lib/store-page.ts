// Section-based store pages for physical products (docs/physical-products-plan.md).
// The page is stored as JSON on the product. It is ALWAYS parsed with parseStorePage before
// saving or rendering: unknown fields are dropped, every string is length-limited plain text
// (rendered as text, never HTML), and media must live in this product's storefront folder.
import { FreeShippingError, parseFreeShipping, type FreeShipping } from "./free-shipping";
import { parseGoogleVerification, parseSeo, SeoSettingsError, type SeoSettings } from "./seo-settings";
import { parseCountdownEnd } from "./countdown-time";
import { claimsVerified } from "./review-refs";
import { GoogleListingError, parseGoogleListing, type GoogleListing } from "./google-product";
import { RELATED_MAX, RELATED_MIN, RELATED_SOURCES, type RelatedSource } from "./related-picks";

export const STORE_PAGE_VERSION = 1;

export const ICONS = [
  "sparkles", "zap", "shield-check", "truck", "heart", "star", "leaf", "droplet", "sun", "moon",
  "battery", "wifi", "smartphone", "dumbbell", "timer", "flame", "gem", "gift", "clock", "check",
  "thumbs-up", "award", "recycle", "feather", "palette", "music", "eye", "smile", "lock", "rotate-ccw",
] as const;
export type IconName = (typeof ICONS)[number];

/** A store image (including animated GIF) or a short muted video. Videos may name a poster image. */
export type Media = {
  path: string; kind: "image" | "video"; alt: string; poster: string | null;
  /** The option value it shows, like Color: Red. Choosing that value brings it to the front of the gallery. */
  forOption?: { name: string; value: string };
};

/** File types each media kind may use; the storefront bucket accepts exactly these. */
export const MEDIA_EXTENSIONS = { image: ["png", "jpg", "jpeg", "webp", "avif", "gif"], video: ["mp4", "webm"] } as const;
export function isAnimatedImage(path: string) { return /\.gif$/i.test(path); }
/** Background treatment: the page colour, the theme's soft surface, or a wash of the brand accent. */
export type Tone = "plain" | "soft" | "accent";
/** Bento: how many cells a tile spans. Masonry: the tile's shape (small 1:1, wide 4:3, tall 3:4, large 4:5). */
export type TileSize = "small" | "wide" | "tall" | "large";
export type BentoTile = { size: TileSize; media: Media | null; icon: IconName | null; title: string; text: string; tone: Tone };
/** A review a real customer gave, entered by the owner. Ratings are whole stars from 1 to 5. */
export type Review = { name: string; location: string; rating: number; title: string; text: string; media: Media | null;
  /** Set only by the page itself for a review a buyer left (lib/reviews.ts); never read from a saved page. */
  buyer?: { id: string; verified: boolean } };
/** Quantity pricing on the hero: buying at least `quantity` takes `percentOff` off every unit. */
export type QuantityOffer = { quantity: number; percentOff: number; label: string };
export const MAX_OFFER_QUANTITY = 10;

type SectionData = {
  /** endsAt (ISO) adds a live countdown to the bar, which drops away once the time is up. */
  announcement: { text: string; endsAt?: string | null };
  hero: { headline: string; subheadline: string; media: Media[]; highlights: string[]; badges: string[]; offers: QuantityOffer[] };
  showcase: { eyebrow: string; headline: string; text: string; media: Media | null; layout: "split" | "centered"; tone: Tone; watermark: string; buttonLabel: string };
  benefits: { title: string; layout: "grid" | "spotlight"; media: Media | null; items: { icon: IconName; title: string; text: string }[] };
  features: { items: { eyebrow: string; title: string; text: string; media: Media | null }[] };
  image_banner: { media: Media | null; headline: string; text: string; buttonLabel: string };
  bento: { eyebrow: string; title: string; layout: "bento" | "masonry"; tiles: BentoTile[] };
  statement: { quote: string; attribution: string; tone: Tone };
  video_strip: { title: string; videos: { media: Media; caption: string }[] };
  how_it_works: { title: string; steps: { title: string; text: string }[] };
  comparison: { title: string; ourLabel: string; theirLabel: string; rows: { feature: string; ours: boolean; theirs: boolean }[] };
  size_guide: { title: string; note: string; columns: string[]; rows: string[][] };
  specs: { title: string; rows: { label: string; value: string }[] };
  reviews: { title: string; items: Review[] };
  guarantee: { title: string; text: string };
  faq: { title: string; items: { question: string; answer: string }[] };
  final_cta: { headline: string; text: string };
  /** Other products from the store: picked by the owner, or chosen automatically from the same collection. */
  related: { title: string; source: RelatedSource; productIds: string[]; count: number; layout: "grid" | "row" };
};
export type SectionType = keyof SectionData;
export type Section = { [T in SectionType]: { id: string; type: T; enabled: boolean; data: SectionData[T] } }[SectionType];
export type StorePage = {
  version: typeof STORE_PAGE_VERSION;
  sections: Section[];
  /** Search and sharing settings (lib/seo-settings.ts); empty fields use the automatic text. */
  seo?: SeoSettings;
  /** A single-product store's Google Search Console code: an HTML tag's content or an HTML file's name. */
  googleVerification?: string;
  /** Free shipping once an order's goods reach a threshold (lib/free-shipping.ts), with the Free-shipping goal app. */
  freeShipping?: FreeShipping;
  /** Google category, audience, colour and size labels for product feeds (lib/google-product.ts). Shoppers never see them. */
  google?: GoogleListing;
};

export const SECTION_LABELS: Record<SectionType, string> = {
  announcement: "Announcement bar", hero: "Hero and buy box", showcase: "Showcase banner", benefits: "Benefits",
  features: "Feature blocks", image_banner: "Image banner", bento: "Bento or masonry grid", statement: "Statement or quote",
  video_strip: "Video strip", how_it_works: "How it works", comparison: "Comparison", size_guide: "Size guide",
  specs: "Specs or ingredients", reviews: "Customer reviews", guarantee: "Guarantee and shipping", faq: "FAQ",
  final_cta: "Final call to action", related: "Related products",
};
/** Sections that may appear at most once, and the hero, which every page needs. */
const SINGLE: SectionType[] = ["announcement", "hero", "reviews", "size_guide", "final_cta", "related"];
const MAX_SECTIONS = 24;

export class StorePageError extends Error {}

function fail(path: string, message: string): never {
  throw new StorePageError(`${path}: ${message}`);
}
function object(value: unknown, path: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(path, "must be an object");
  return value as Record<string, unknown>;
}
/** A name or place the owner typed can't borrow the mark only real purchases get. */
function typed(value: string, path: string) {
  if (claimsVerified(value)) throw new StorePageError(`${path}: "Verified" is added by PodStore to reviews from real purchases. Remove it from what you type.`);
  return value;
}
function text(value: unknown, path: string, max: number, required = false) {
  if (value === undefined || value === null) value = "";
  if (typeof value !== "string") fail(path, "must be text");
  // Strip control characters except newlines; keep everything plain text.
  const clean = value.replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "").trim();
  if (clean.length > max) fail(path, `must be ${max} characters or fewer`);
  if (required && !clean) fail(path, "is required");
  return clean;
}
function list<T>(value: unknown, path: string, max: number, item: (entry: unknown, path: string) => T) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) fail(path, "must be a list");
  if (value.length > max) fail(path, `can have at most ${max} entries`);
  return value.map((entry, index) => item(entry, `${path}[${index}]`));
}
function bool(value: unknown) { return value === true; }
function whole(value: unknown, path: string, min: number, max: number) {
  const number = typeof value === "string" && value.trim() ? Number(value) : value;
  if (typeof number !== "number" || !Number.isInteger(number) || number < min || number > max) fail(path, `must be a whole number from ${min} to ${max}`);
  return number;
}
function choice<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? value as T : fallback;
}
const TONES = ["plain", "soft", "accent"] as const;

/** Storefront media must sit in this product's folder of the public storefront bucket. */
export function mediaPrefix(storeId: string, productId: string) { return `${storeId}/${productId}/`; }
function storeFile(value: unknown, path: string, prefix: string, kind: Media["kind"]) {
  const filePath = text(value, path, 300, true);
  if (!filePath.startsWith(prefix) || !/^[A-Za-z0-9/_.-]+$/.test(filePath) || filePath.includes("..")) fail(path, "is not a file from this store");
  const extension = filePath.split(".").pop()!.toLowerCase();
  if (!(MEDIA_EXTENSIONS[kind] as readonly string[]).includes(extension)) fail(path, `must be a ${MEDIA_EXTENSIONS[kind].join(", ")} file`);
  return filePath;
}
function media(value: unknown, path: string, prefix: string, kinds: Media["kind"][] = ["image", "video"]): Media {
  const raw = object(value, path);
  const kind = raw.kind === "video" ? "video" : raw.kind === "image" ? "image" : fail(`${path}.kind`, "must be image or video");
  if (!kinds.includes(kind)) fail(`${path}.kind`, `must be ${kinds.join(" or ")}`);
  const mediaPath = storeFile(raw.path, `${path}.path`, prefix, kind);
  // A poster is the still shown before a video loads, and for visitors who turned off motion.
  const poster = kind === "video" && raw.poster ? storeFile(raw.poster, `${path}.poster`, prefix, "image") : null;
  const link = raw.forOption && typeof raw.forOption === "object" ? raw.forOption as Record<string, unknown> : null;
  // A link to a colour (or any option value). A half-made one, without a name or value, links nothing.
  const named = link ? { name: text(link.name, `${path}.forOption.name`, 40), value: text(link.value, `${path}.forOption.value`, 60) } : null;
  const forOption = named?.name && named.value ? named : null;
  return { path: mediaPath, kind, alt: text(raw.alt, `${path}.alt`, 160), poster, ...(forOption ? { forOption } : {}) };
}

function parseData(type: SectionType, raw: Record<string, unknown>, path: string, prefix: string): SectionData[SectionType] {
  switch (type) {
    case "announcement": {
      const endsAt = parseCountdownEnd(raw.endsAt);
      if (endsAt === undefined) fail(`${path}.endsAt`, "must be a date within the next year");
      return { text: text(raw.text, `${path}.text`, 120, true), endsAt };
    }
    case "hero": return {
      headline: text(raw.headline, `${path}.headline`, 120), subheadline: text(raw.subheadline, `${path}.subheadline`, 300),
      media: list(raw.media, `${path}.media`, 12, (entry, p) => media(entry, p, prefix)),
      highlights: list(raw.highlights, `${path}.highlights`, 6, (entry, p) => text(entry, p, 90, true)),
      badges: list(raw.badges, `${path}.badges`, 4, (entry, p) => text(entry, p, 40, true)),
      offers: quantityOffers(raw.offers, `${path}.offers`),
    };
    case "showcase": return {
      eyebrow: text(raw.eyebrow, `${path}.eyebrow`, 60), headline: text(raw.headline, `${path}.headline`, 120, true),
      text: text(raw.text, `${path}.text`, 300), media: raw.media ? media(raw.media, `${path}.media`, prefix, ["image"]) : null,
      layout: choice(raw.layout, ["split", "centered"] as const, "split"), tone: choice(raw.tone, TONES, "soft"),
      watermark: text(raw.watermark, `${path}.watermark`, 24), buttonLabel: text(raw.buttonLabel, `${path}.buttonLabel`, 30),
    };
    case "image_banner": return {
      media: raw.media ? media(raw.media, `${path}.media`, prefix) : null, headline: text(raw.headline, `${path}.headline`, 120),
      text: text(raw.text, `${path}.text`, 300), buttonLabel: text(raw.buttonLabel, `${path}.buttonLabel`, 30),
    };
    case "bento": return {
      eyebrow: text(raw.eyebrow, `${path}.eyebrow`, 60), title: text(raw.title, `${path}.title`, 100),
      layout: choice(raw.layout, ["bento", "masonry"] as const, "bento"),
      tiles: list(raw.tiles, `${path}.tiles`, 12, (entry, p) => {
        const item = object(entry, p);
        const tile: BentoTile = {
          size: choice(item.size, ["small", "wide", "tall", "large"] as const, "small"),
          media: item.media ? media(item.media, `${p}.media`, prefix) : null,
          icon: (ICONS as readonly string[]).includes(item.icon as string) ? item.icon as IconName : null,
          title: text(item.title, `${p}.title`, 60), text: text(item.text, `${p}.text`, 160),
          tone: choice(item.tone, TONES, "soft"),
        };
        if (!tile.media && !tile.title) fail(p, "needs an image or a title");
        return tile;
      }),
    };
    case "statement": return {
      quote: text(raw.quote, `${path}.quote`, 300, true), attribution: text(raw.attribution, `${path}.attribution`, 80),
      tone: choice(raw.tone, TONES, "accent"),
    };
    case "benefits": return {
      title: text(raw.title, `${path}.title`, 100), layout: choice(raw.layout, ["grid", "spotlight"] as const, "grid"),
      media: raw.media ? media(raw.media, `${path}.media`, prefix, ["image"]) : null,
      items: list(raw.items, `${path}.items`, 8, (entry, p) => {
        const item = object(entry, p);
        const icon = (ICONS as readonly string[]).includes(item.icon as string) ? item.icon as IconName : "check";
        return { icon, title: text(item.title, `${p}.title`, 60, true), text: text(item.text, `${p}.text`, 220) };
      }),
    };
    case "features": return {
      items: list(raw.items, `${path}.items`, 8, (entry, p) => {
        const item = object(entry, p);
        return { eyebrow: text(item.eyebrow, `${p}.eyebrow`, 40), title: text(item.title, `${p}.title`, 90, true), text: text(item.text, `${p}.text`, 600), media: item.media ? media(item.media, `${p}.media`, prefix) : null };
      }),
    };
    case "video_strip": return {
      title: text(raw.title, `${path}.title`, 100),
      videos: list(raw.videos, `${path}.videos`, 8, (entry, p) => {
        const item = object(entry, p);
        return { media: media(item.media, `${p}.media`, prefix, ["video"]), caption: text(item.caption, `${p}.caption`, 120) };
      }),
    };
    case "how_it_works": return {
      title: text(raw.title, `${path}.title`, 100),
      steps: list(raw.steps, `${path}.steps`, 6, (entry, p) => {
        const item = object(entry, p);
        return { title: text(item.title, `${p}.title`, 80, true), text: text(item.text, `${p}.text`, 300) };
      }),
    };
    case "comparison": return {
      title: text(raw.title, `${path}.title`, 100), ourLabel: text(raw.ourLabel, `${path}.ourLabel`, 40) || "Ours",
      theirLabel: text(raw.theirLabel, `${path}.theirLabel`, 40) || "Others",
      rows: list(raw.rows, `${path}.rows`, 12, (entry, p) => {
        const item = object(entry, p);
        return { feature: text(item.feature, `${p}.feature`, 100, true), ours: bool(item.ours), theirs: bool(item.theirs) };
      }),
    };
    case "size_guide": {
      const columns = list(raw.columns, `${path}.columns`, 8, (entry, p) => text(entry, p, 30, true));
      return {
        title: text(raw.title, `${path}.title`, 100), note: text(raw.note, `${path}.note`, 300), columns,
        rows: list(raw.rows, `${path}.rows`, 15, (entry, p) => {
          const cells = list(entry, p, 8, (cell, cp) => text(cell, cp, 30));
          if (cells.length !== columns.length) fail(p, "must have one value per column");
          return cells;
        }),
      };
    }
    case "specs": return {
      title: text(raw.title, `${path}.title`, 100),
      rows: list(raw.rows, `${path}.rows`, 25, (entry, p) => {
        const item = object(entry, p);
        return { label: text(item.label, `${p}.label`, 60, true), value: text(item.value, `${p}.value`, 300, true) };
      }),
    };
    case "reviews": return {
      title: text(raw.title, `${path}.title`, 100),
      items: list(raw.items, `${path}.items`, 30, (entry, p) => {
        const item = object(entry, p);
        return {
          name: typed(text(item.name, `${p}.name`, 60, true), p), location: typed(text(item.location, `${p}.location`, 60), p),
          rating: whole(item.rating ?? 5, `${p}.rating`, 1, 5), title: text(item.title, `${p}.title`, 90),
          text: text(item.text, `${p}.text`, 800, true), media: item.media ? media(item.media, `${p}.media`, prefix, ["image"]) : null,
        };
      }),
    };
    case "guarantee": return { title: text(raw.title, `${path}.title`, 100, true), text: text(raw.text, `${path}.text`, 600) };
    case "faq": return {
      title: text(raw.title, `${path}.title`, 100),
      items: list(raw.items, `${path}.items`, 15, (entry, p) => {
        const item = object(entry, p);
        return { question: text(item.question, `${p}.question`, 160, true), answer: text(item.answer, `${p}.answer`, 1200, true) };
      }),
    };
    case "final_cta": return { headline: text(raw.headline, `${path}.headline`, 120, true), text: text(raw.text, `${path}.text`, 300) };
    case "related": {
      const ids = list(raw.productIds, `${path}.productIds`, RELATED_MAX, (entry, p) => {
        const id = text(entry, p, 80, true);
        if (!/^[A-Za-z0-9-]+$/.test(id)) fail(p, "is not a product from this store");
        return id;
      });
      return {
        title: text(raw.title, `${path}.title`, 100), source: choice(raw.source, RELATED_SOURCES, "auto"),
        productIds: [...new Set(ids)], count: raw.count === undefined ? 4 : whole(raw.count, `${path}.count`, RELATED_MIN, RELATED_MAX),
        layout: choice(raw.layout, ["grid", "row"] as const, "grid"),
      };
    }
  }
}

/** Up to three tiers, each for a larger quantity and a bigger discount than the one before. */
function quantityOffers(value: unknown, path: string): QuantityOffer[] {
  const offers = list(value, path, 3, (entry, p) => {
    const item = object(entry, p);
    return {
      quantity: whole(item.quantity, `${p}.quantity`, 2, MAX_OFFER_QUANTITY), percentOff: whole(item.percentOff, `${p}.percentOff`, 1, 50),
      label: text(item.label, `${p}.label`, 40),
    };
  });
  offers.forEach((offer, index) => {
    const before = offers[index - 1];
    if (before && (offer.quantity <= before.quantity || offer.percentOff <= before.percentOff)) fail(`${path}[${index}]`, "must be for more items and a bigger discount than the tier above");
  });
  return offers;
}

/** The discount for buying `quantity`: the best tier the quantity reaches, or none. */
export function offerFor(offers: readonly QuantityOffer[], quantity: number) {
  return [...offers].reverse().find((offer) => quantity >= offer.quantity) ?? null;
}
/** The unit price after a quantity discount, rounded to the cent. */
export function discountedUnit(unitAmount: number, offer: QuantityOffer | null) {
  return offer ? Math.round(unitAmount * (100 - offer.percentOff) / 100) : unitAmount;
}

/** Validates and normalises a stored or submitted page. Throws StorePageError with a readable path. */
export function parseStorePage(value: unknown, storeId: string, productId: string): StorePage {
  const raw = object(value, "page");
  if (raw.version !== STORE_PAGE_VERSION) fail("page.version", `must be ${STORE_PAGE_VERSION}`);
  const prefix = mediaPrefix(storeId, productId);
  const seen = new Set<string>();
  const sections = list(raw.sections, "page.sections", MAX_SECTIONS, (entry, path) => {
    const section = object(entry, path);
    const type = section.type as SectionType;
    if (!(type in SECTION_LABELS)) fail(`${path}.type`, "is not a known section");
    const id = text(section.id, `${path}.id`, 40, true);
    if (!/^[a-z0-9-]+$/.test(id) || seen.has(id)) fail(`${path}.id`, "must be unique lowercase letters, numbers, and hyphens");
    seen.add(id);
    return { id, type, enabled: section.enabled !== false, data: parseData(type, object(section.data ?? {}, `${path}.data`), `${path}.data`, prefix) } as Section;
  });
  for (const type of SINGLE) {
    if (sections.filter((section) => section.type === type).length > 1) fail("page.sections", `${SECTION_LABELS[type]} can only appear once`);
  }
  let seo: SeoSettings | undefined;
  let googleVerification = "";
  try {
    seo = parseSeo(raw.seo, (path) => storeFile(path, "page.seo.image", prefix, "image"));
    googleVerification = parseGoogleVerification(raw.googleVerification);
  } catch (error) {
    if (error instanceof SeoSettingsError) fail("page.seo", error.message);
    throw error;
  }
  let freeShipping: FreeShipping | undefined;
  try {
    freeShipping = parseFreeShipping(raw.freeShipping);
  } catch (error) {
    if (error instanceof FreeShippingError) fail("page.freeShipping", error.message);
    throw error;
  }
  let google: GoogleListing | undefined;
  try {
    google = parseGoogleListing(raw.google);
  } catch (error) {
    if (error instanceof GoogleListingError) fail("page.google", error.message);
    throw error;
  }
  return {
    version: STORE_PAGE_VERSION, sections, ...(seo ? { seo } : {}), ...(googleVerification ? { googleVerification } : {}),
    ...(freeShipping ? { freeShipping } : {}), ...(google ? { google } : {}),
  };
}

/**
 * Requirements to publish: a visible hero, and a product photo to show in it. The gallery also shows
 * variant photos, so a photo on an active variant counts.
 */
export function storePageReadiness(page: StorePage, variantPhoto = false) {
  const hero = page.sections.find((section) => section.type === "hero" && section.enabled);
  const problems: string[] = [];
  if (!hero) problems.push("Add and enable the Hero and buy box section.");
  else if (hero.type === "hero" && !variantPhoto && !hero.data.media.some((item) => item.kind === "image")) problems.push("Add a product photo to the hero gallery or to a variant.");
  return problems;
}

/**
 * A sensible starting page for a new physical product, in the recommended order. It makes no promise about
 * delivery or returns except `claims`, the ones the store's settings make true (trueClaims in lib/store-details.ts).
 */
export function starterStorePage(claims: string[] = []): StorePage {
  return {
    version: STORE_PAGE_VERSION,
    sections: [
      ...(claims.includes("Free US shipping") ? [{ id: "announcement", type: "announcement" as const, enabled: true, data: { text: "Free shipping on every US order" } }] : []),
      { id: "hero", type: "hero", enabled: true, data: { headline: "", subheadline: "", media: [], highlights: [], badges: [...claims, "Secure checkout"], offers: [] } },
      { id: "benefits", type: "benefits", enabled: true, data: { title: "Why you'll love it", layout: "grid", media: null, items: [] } },
      { id: "features", type: "features", enabled: true, data: { items: [] } },
      { id: "how-it-works", type: "how_it_works", enabled: false, data: { title: "How it works", steps: [] } },
      { id: "comparison", type: "comparison", enabled: false, data: { title: "Why it's different", ourLabel: "Ours", theirLabel: "Others", rows: [] } },
      { id: "specs", type: "specs", enabled: false, data: { title: "Specifications", rows: [] } },
      { id: "reviews", type: "reviews", enabled: true, data: { title: "What customers say", items: [] } },
      { id: "guarantee", type: "guarantee", enabled: true, data: { title: "Shipping and returns", text: "" } },
      { id: "faq", type: "faq", enabled: true, data: { title: "Questions, answered", items: [] } },
      { id: "final-cta", type: "final_cta", enabled: true, data: { headline: "Ready when you are", text: "" } },
    ],
  };
}
