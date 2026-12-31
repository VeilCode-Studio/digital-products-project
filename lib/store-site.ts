import { parseGoogleVerification, parseSeo, SeoSettingsError, type SeoSettings } from "./seo-settings";
import { parseCountdownEnd } from "./countdown-time";
import { FreeShippingError, parseFreeShipping, type FreeShipping } from "./free-shipping";
import { contrastRatio, onAccent } from "./color-contrast";
import { claimsVerified, parseReviewRef, type ReviewRef } from "./review-refs";

export type StoreMode = "spotlight" | "catalog";
export const SITE_LAYOUTS = [
  "editorial",
  "gallery",
  "boutique",
  "studio",
] as const;
export const SITE_FONTS = [
  "inter",
  "space",
  "fraunces",
  "bricolage",
  "manrope",
  "jakarta",
  "playfair",
  "cormorant",
  "dmserif",
  "syne",
  "outfit",
] as const;
/** Fonts for paragraphs: readable at small sizes. */
/** The heading fonts with serifs: emails, which can't load a shop's font, use a serif for these. */
export const SERIF_FONTS: readonly (typeof SITE_FONTS)[number][] = ["fraunces", "playfair", "cormorant", "dmserif"];
export const SITE_BODY_FONTS = ["inter", "manrope", "jakarta", "dmsans", "outfit", "lora"] as const;
/** Each font's own name, for menus. */
export const FONT_NAMES: Record<(typeof SITE_FONTS)[number] | (typeof SITE_BODY_FONTS)[number], string> = {
  inter: "Inter",
  space: "Space Grotesk",
  fraunces: "Fraunces",
  bricolage: "Bricolage Grotesque",
  manrope: "Manrope",
  jakarta: "Plus Jakarta Sans",
  playfair: "Playfair Display",
  cormorant: "Cormorant Garamond",
  dmserif: "DM Serif Display",
  syne: "Syne",
  outfit: "Outfit",
  dmsans: "DM Sans",
  lora: "Lora",
};
/** The original fonts, used when a look is generated so earlier generated looks stay the same. */
const GENERATED_FONTS = ["inter", "space", "fraunces", "bricolage", "manrope", "jakarta"] as const;
export type SiteLook = {
  background: string;
  surface: string;
  text: string;
  muted: string;
  accent: string;
  /** A second accent, for value columns and chosen italic words; absent stores use the accent for both. */
  accent2?: string;
  font: (typeof SITE_FONTS)[number];
  bodyFont: (typeof SITE_BODY_FONTS)[number];
  radius: number;
  layout: (typeof SITE_LAYOUTS)[number];
  columns: 2 | 3 | 4;
  imageRatio: "square" | "portrait" | "landscape";
  /** Optional finishing touches; older stores without them keep the original look. */
  header?: (typeof SITE_HEADERS)[number];
  hero?: (typeof SITE_HEROES)[number];
  /** Footer background colour; null or absent uses the store's surface colour. */
  footer?: string | null;
  headingCase?: (typeof SITE_CASES)[number];
  /** How the header arranges the name, menu and icons on wide screens; phones always get the compact header. */
  headerLayout?: (typeof HEADER_LAYOUTS)[number];
  /** False lets the header scroll away with the page; absent keeps it pinned. */
  stickyHeader?: false;
  /** Underlines the menu link of the page a shopper is on. */
  menuLine?: true;
  /** Sets the announcement bar in italic. */
  announcementItalic?: true;
  /** False leaves the small arrow off buttons; absent keeps it. */
  buttonArrows?: false;
  footerLayout?: (typeof FOOTER_LAYOUTS)[number];
  /** The collection buttons (All, Tops, ...): absent wraps them onto as many lines as they need. */
  pills?: Exclude<(typeof PILL_LAYOUTS)[number], "wrap">;
};
export const SITE_HEADERS = ["bar", "floating"] as const;
export const SITE_HEROES = ["split", "full", "framed"] as const;
export const SITE_CASES = ["normal", "lower", "upper"] as const;
/**
 * What the search icon opens: a pop-up, a panel from the top or the side, or a pop-up from a search box in
 * the header. Stores without a choice open the shop page.
 */
export const SEARCH_STYLES = ["popup", "top", "side", "bar"] as const;
export const HEADER_LAYOUTS = ["classic", "left", "centered", "minimal"] as const;
export const FOOTER_LAYOUTS = ["columns", "centered", "minimal", "statement", "row"] as const;
/** One line that swipes sideways, wrapping onto more lines on phones only, or wrapping on every screen. */
export const PILL_LAYOUTS = ["scroll", "wrap-phone", "wrap"] as const;
/** Social profiles a store can link from its footer and menu, with the web addresses each accepts. */
export const SOCIAL_NETWORKS = {
  instagram: { label: "Instagram", hosts: ["instagram.com"] },
  tiktok: { label: "TikTok", hosts: ["tiktok.com"] },
  facebook: { label: "Facebook", hosts: ["facebook.com", "fb.com"] },
  youtube: { label: "YouTube", hosts: ["youtube.com", "youtu.be"] },
  pinterest: { label: "Pinterest", hosts: ["pinterest.com", "pin.it"] },
  x: { label: "X", hosts: ["x.com", "twitter.com"] },
  threads: { label: "Threads", hosts: ["threads.net", "threads.com"] },
  linkedin: { label: "LinkedIn", hosts: ["linkedin.com"] },
} as const;
export type SocialNetwork = keyof typeof SOCIAL_NETWORKS;
/** A profile link, or null when the address isn't on that network's site. */
export function socialUrl(network: SocialNetwork, value: string) {
  try {
    const url = new URL(/^https?:\/\//i.test(value.trim()) ? value.trim() : `https://${value.trim()}`);
    const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    if (!SOCIAL_NETWORKS[network].hosts.some((h) => host === h || host.endsWith(`.${h}`))) return null;
    url.protocol = "https:";
    const href = url.toString();
    return href.length <= 300 ? href : null;
  } catch {
    return null;
  }
}
export const SECTION_TYPES = [
  "hero",
  "collections",
  "products",
  "story",
  "values",
  "banner",
  "quote",
  "newsletter",
  "feature",
  "gallery",
  "spotlight",
  "testimonials",
  "faq",
  "stats",
] as const;
/** Per-block finishing: background, breathing room and text alignment. */
export const BLOCK_TONES = ["plain", "soft", "accent", "dark"] as const;
export const BLOCK_SPACING = ["compact", "normal", "roomy"] as const;
export const BLOCK_ALIGN = ["left", "center"] as const;
/** Which screens a block shows on; absent means every screen. */
export const BLOCK_SHOW = ["desktop", "mobile"] as const;
/** Blocks that can play a silent looping video in place of their photo. */
export const VIDEO_BLOCKS: readonly (typeof SECTION_TYPES)[number][] = ["hero", "banner", "feature"];
/**
 * Layouts a block can choose: photo side for "feature" and "hero" (without one the hero follows the store's
 * own style), tile pattern for "gallery", the arched-photo style for "story", divided columns for "values",
 * and photo, name and link without prices for "products".
 */
export const BLOCK_LAYOUTS = ["left", "right", "grid", "mosaic", "editorial", "columns", "simple"] as const;
export const MAX_BLOCK_ITEMS = 12;
/** Blocks whose title is a heading, so it can have a small label above it and words set in italic. */
export const HEADING_BLOCKS: readonly (typeof SECTION_TYPES)[number][] = SECTION_TYPES.filter((t) => t !== "quote" && t !== "spotlight");
/** Blocks that can show a text link next to (or instead of) their button. */
export const LINK_BLOCKS: readonly (typeof SECTION_TYPES)[number][] = ["hero", "feature", "story", "banner"];
/** The help and policy pages every storefront has, which any button or link can open. */
export const POLICY_PAGES = {
  support: "Contact us",
  refunds: "Shipping & returns",
  privacy: "Privacy policy",
  terms: "Terms of sale",
} as const;
const POLICY_TARGETS = Object.keys(POLICY_PAGES).map((page) => `policy:${page}`);
/** A heading's words, as italicWords counts them. */
export const headingWords = (title: string) => title.split(/\s+/).filter(Boolean);
export type SiteCollection = {
  id: string;
  slug: string;
  name: string;
  description: string;
  productIds: string[];
  /** The collection's tile photo; without one the tile shows its first product's photo. */
  imagePath?: string | null;
  /** Search and sharing settings (lib/seo-settings.ts); empty fields use the automatic text. */
  seo?: SeoSettings;
};
export type SitePage = {
  id: string;
  slug: string;
  title: string;
  body: string;
  /** Section blocks, the same ones as the homepage; when present they show instead of the body. */
  sections?: SiteSection[];
  /** The owner went back to the plain text: the blocks are kept but not shown. */
  plain?: true;
  seo?: SeoSettings;
};
export type SiteSection = {
  id: string;
  type: (typeof SECTION_TYPES)[number];
  enabled: boolean;
  title: string;
  text: string;
  /** A small label above the heading; without one, hero and story blocks keep their own. */
  label?: string;
  /** Positions of the heading's words set in italic, counting from 0 (see headingWords). */
  italicWords?: number[];
  /** Italic words take the accent colour unless they should match the rest of the heading. */
  italicColor?: "text" | "second";
  /** The newsletter block's small print, or a smaller paragraph under a photo-with-text block's words. */
  note?: string;
  /** A photo for blocks that show one (story, banner, feature). */
  imagePath?: string | null;
  /** A silent looping video (hero, banner, feature); the block's photo is its poster. */
  videoPath?: string | null;
  show?: (typeof BLOCK_SHOW)[number];
  tone?: (typeof BLOCK_TONES)[number];
  spacing?: (typeof BLOCK_SPACING)[number];
  align?: (typeof BLOCK_ALIGN)[number];
  layout?: (typeof BLOCK_LAYOUTS)[number];
  /**
   * A call to action; target is a menu target (home, shop, collection:, page:), product:<id>,
   * policy:<page>, or section:<id> to scroll to another block on the same page.
   */
  button?: { label: string; target: string } | null;
  /** A second action shown as an underlined text link. */
  link?: { label: string; target: string } | null;
  /** The products a products block shows, in order; without any it shows the featured ones. */
  productIds?: string[];
  /** The product a spotlight block shows. */
  productId?: string | null;
  /** Repeating content: gallery tiles, customer quotes, questions, numbers. */
  items?: SiteSectionItem[];
  /** A quote block showing a buyer's published review; it then holds no typed words (lib/review-refs.ts). */
  review?: ReviewRef | null;
};
/** One entry in a repeating block. What title and text mean depends on the block (see BLOCKS in the studio). */
export type SiteSectionItem = { title: string; text: string; imagePath?: string | null; target?: string | null; review?: ReviewRef | null };
export type StoreSite = {
  id?: string;
  productIds: string[];
  version: 1;
  mode: StoreMode;
  /** Public showroom: browsing is available, but no payment can be started. */
  checkoutEnabled?: false;
  name: string;
  description: string;
  logoPath: string | null;
  /** The browser-tab icon; without one the logo is used, then a monogram (lib/site-icons.ts). */
  faviconPath?: string | null;
  heroImagePath: string | null;
  announcement: string;
  search?: (typeof SEARCH_STYLES)[number];
  featuredIds: string[];
  heroProductId: string | null;
  look: SiteLook;
  collections: SiteCollection[];
  pages: SitePage[];
  navigation: { label: string; target: string }[];
  sections: SiteSection[];
  /** The design template this store started from, used for tailored tips. */
  template?: string;
  /** The order bump: one product offered in the bag, with a short line on why it goes well. */
  bagOffer?: { productId: string; headline: string } | null;
  /** A sale countdown in a bar above the header. It disappears by itself once the time is up. */
  countdown?: { label: string; endsAt: string } | null;
  /** Free shipping once the bag's goods reach a threshold (lib/free-shipping.ts), with the Free-shipping goal app. */
  freeShipping?: FreeShipping | null;
  /** Gift cards sold on this storefront (lib/gift-cards.ts): amounts in the smallest currency unit. */
  giftCards?: { enabled: boolean; amounts: number[]; currency: string } | null;
  /** Social profiles shown in the footer and menu, in the owner's order. */
  social?: { network: SocialNetwork; url: string }[];
  /** A short line in the footer; without one the footer shows the store description. */
  footerNote?: string;
  /** The home page's search and sharing settings (lib/seo-settings.ts). */
  seo?: SeoSettings;
  /** Google Search Console's verification: an HTML tag's code, or an HTML file's name. */
  googleVerification?: string;
};
export type SiteProduct = {
  description?: string;
  storefrontId?: string | null;
  id: string;
  slug: string;
  href: string;
  name: string;
  tagline: string;
  kind: "digital" | "physical";
  image: string | null;
  /** Gallery photos in order, the first being `image` (physical products). */
  images?: string[];
  price: number | null;
  currency: string;
  draft: boolean;
  offers?: import("./store-page").QuantityOffer[];
  /** Every option's counted stock ran out (lib/stock.ts). */
  soldOut?: boolean;
  /** Ad companies whose pixel is set on this product itself, besides its storefront's. */
  adPlatforms?: string[];
  /** Its US delivery is the supplier's price or free, so the bag asks for the price (lib/shipping-countries.ts). */
  quoted?: boolean;
  variants: {
    id: string;
    label: string;
    price: number;
    image: string | null;
    soldOut?: boolean;
    /** Colour, size and so on by name. On live pages only the bag offer carries them, to keep pages light. */
    options?: Record<string, string>;
  }[];
};

export class SiteError extends Error {}
/** Membership applies to every surface; featured products are a homepage arrangement only. */
export function productsForSite(site: StoreSite, products: SiteProduct[]) {
  return products.filter(
    (p) =>
      site.productIds.includes(p.id) &&
      (site.mode !== "spotlight" || p.id === site.heroProductId),
  );
}
const fail = (message: string): never => {
  throw new SiteError(message);
};
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : fail("Store settings must be an object.");
const text = (value: unknown, max: number, label: string, required = false) =>
  typeof value === "string" &&
  value.length <= max &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value) &&
  (!required || !!value.trim())
    ? value.trim()
    : fail(
        `${label} ${required ? "is required and " : ""}must be ${max} characters or fewer.`,
      );
const list = (value: unknown, max: number, label: string): unknown[] =>
  Array.isArray(value) && value.length <= max
    ? value
    : fail(`${label} allows up to ${max} items.`);
export const siteSlug = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64);
const slug = (v: unknown) =>
  typeof v === "string" &&
  /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v) &&
  v.length <= 64
    ? v
    : fail("Use a short address with letters, numbers and hyphens.");
const id = (v: unknown) =>
  typeof v === "string" && /^[a-z0-9][a-z0-9-]{0,99}$/i.test(v)
    ? v
    : fail("A product or section identifier is invalid.");
function unique<T>(values: T[], key: (v: T) => string, label: string) {
  if (new Set(values.map(key)).size !== values.length)
    fail(`${label} must be unique.`);
  return values;
}
export const MAX_SECTIONS = 16;
const SITE_IMAGE = /^[0-9a-f-]{36}\/site\/[0-9a-f-]{36}\.(jpg|png|webp|avif)$/;
const SITE_VIDEO = /^[0-9a-f-]{36}\/site\/[0-9a-f-]{36}\.(mp4|webm)$/;
export const isSiteVideo = (path: string) => SITE_VIDEO.test(path);
const siteMedia = (v: unknown) =>
  v == null ? null : typeof v === "string" && SITE_IMAGE.test(v) ? v : fail("Choose an image uploaded to this store.");
/** Search settings, with a photo that must be one uploaded to this store. */
const siteSeo = (v: unknown) => {
  try {
    return parseSeo(v, (path) => siteMedia(path) ?? fail("Choose a share photo uploaded to this store."));
  } catch (error) {
    if (error instanceof SeoSettingsError) fail(error.message);
    throw error;
  }
};
const siteVideo = (v: unknown) =>
  v == null ? null : typeof v === "string" && SITE_VIDEO.test(v) ? v : fail("Choose a video uploaded to this store.");
/** What a block may point at: checked against one storefront, or only for shape in the saved-block library. */
type SectionRules = {
  media: (v: unknown) => string | null;
  target: (v: unknown) => string | null;
  product: (v: unknown) => string;
  /** Whether a product may be picked for a products block; others are left out. */
  member: (id: string) => boolean;
};
/** Italic words as positions. Words written out ("wear than to say") are found in the heading, in order. */
function parseItalicWords(value: unknown, title: string): number[] {
  const words = headingWords(title);
  const found = new Set<number>();
  let from = 0;
  for (const entry of list(value, 40, "Italic words")) {
    if (typeof entry === "string") {
      const phrase = headingWords(entry);
      const at = phrase.length ? words.findIndex((_, i) => i >= from && phrase.every((word, j) => words[i + j] === word)) : -1;
      if (at < 0) continue;
      phrase.forEach((_, j) => found.add(at + j));
      from = at + phrase.length;
    } else if (Number.isInteger(entry) && (entry as number) >= 0 && (entry as number) < words.length) found.add(entry as number);
  }
  return [...found].sort((a, b) => a - b);
}
const review = (v: unknown) => parseReviewRef(v) ?? fail("Choose the review again: it wasn't saved correctly.");
/** Who a typed quote is from. Only a buyer's own review carries the verified mark. */
const typedName = (name: string) =>
  claimsVerified(name) ? fail("“Verified” is added by PodStore to buyers' own reviews. Remove it from the name you typed, or choose a review.") : name;
const pick = <T extends readonly string[]>(v: unknown, options: T, label: string): T[number] | undefined =>
  v == null ? undefined : options.includes(v as string) ? (v as T[number]) : fail(`Choose a valid ${label}.`);
function parseSection(entry: unknown, { media, target, product, member }: SectionRules): SiteSection {
  const s = object(entry);
  if (!SECTION_TYPES.includes(s.type as never) || typeof s.enabled !== "boolean") fail("A homepage section is invalid.");
  const type = s.type as SiteSection["type"];
  const tone = pick(s.tone, BLOCK_TONES, "block background");
  const spacing = pick(s.spacing, BLOCK_SPACING, "block spacing");
  const align = pick(s.align, BLOCK_ALIGN, "block alignment");
  const layout = pick(s.layout, BLOCK_LAYOUTS, "block layout");
  if (layout === "editorial" && type !== "story") fail("Only the story block has the editorial style.");
  if (layout === "columns" && type !== "values") fail("Only the promises block can show columns.");
  if (layout === "simple" && type !== "products") fail("Only the products block has the simple style.");
  const show = pick(s.show, BLOCK_SHOW, "screen setting");
  const videoPath = s.videoPath == null ? null : VIDEO_BLOCKS.includes(type) ? siteVideo(s.videoPath) : fail("Only the welcome banner, colour banner and photo with text blocks can play a video.");
  const b = s.button == null ? null : object(s.button);
  const button = b && text(b.label, 40, "Button label").trim() ? { label: text(b.label, 40, "Button label"), target: target(b.target) ?? "shop" } : null;
  const l = s.link == null || !LINK_BLOCKS.includes(type) ? null : object(s.link);
  const link = l && text(l.label, 60, "Link text").trim() ? { label: text(l.label, 60, "Link text"), target: target(l.target) ?? "shop" } : null;
  const title = text(s.title, 160, "Section title");
  const heading = HEADING_BLOCKS.includes(type);
  const label = heading && s.label != null ? text(s.label, 60, "Small label") : "";
  const italicWords = heading && s.italicWords != null ? parseItalicWords(s.italicWords, title) : [];
  const productIds = type === "products" && s.productIds != null
    ? [...new Set(list(s.productIds, 12, "Chosen products").map(id))].filter(member)
    : [];
  const noteMax = type === "newsletter" ? 160 : type === "feature" ? 400 : 0;
  const productId = s.productId == null || s.productId === "" ? null : product(s.productId);
  const items = s.items == null ? undefined : list(s.items, MAX_BLOCK_ITEMS, "Block items").map((entry) => {
    const item = object(entry);
    if (type === "testimonials" && item.review != null) return { title: "", text: "", review: review(item.review) };
    if (type === "testimonials" && typeof item.title === "string") typedName(item.title);
    return {
      title: text(item.title, 160, "Item title"),
      text: text(item.text, 1000, "Item text"),
      ...(item.imagePath != null ? { imagePath: media(item.imagePath) } : {}),
      ...(item.target != null && item.target !== "" ? { target: target(item.target) } : {}),
    };
  });
  const quoted = type === "quote" && s.review != null ? review(s.review) : null;
  if (type === "quote" && !quoted && typeof s.text === "string") typedName(s.text);
  return {
    id: id(s.id),
    type,
    enabled: s.enabled as boolean,
    title: quoted ? "" : title,
    text: quoted ? "" : text(s.text, 1800, "Section text"),
    ...(quoted ? { review: quoted } : {}),
    ...(label ? { label } : {}),
    ...(italicWords.length ? { italicWords, ...(s.italicColor === "text" || s.italicColor === "second" ? { italicColor: s.italicColor as "text" | "second" } : {}) } : {}),
    ...(noteMax && typeof s.note === "string" && s.note.trim() ? { note: text(s.note, noteMax, "Small print") } : {}),
    ...(s.imagePath != null ? { imagePath: media(s.imagePath) } : {}),
    ...(videoPath ? { videoPath } : {}),
    ...(show ? { show } : {}),
    ...(tone && tone !== "plain" ? { tone } : {}),
    ...(spacing && spacing !== "normal" ? { spacing } : {}),
    ...(align && align !== "left" ? { align } : {}),
    ...(layout ? { layout } : {}),
    ...(button ? { button } : {}),
    ...(link ? { link } : {}),
    ...(productId ? { productId } : {}),
    ...(productIds.length ? { productIds } : {}),
    ...(items ? { items } : {}),
  };
}
const SAVED_TARGET = /^(home|shop|gift-card|(collection|page|product|section|policy):[a-z0-9][a-z0-9-]{0,99})$/i;
/**
 * A block saved to the workspace's library (lib/saved-sections.ts). Its links are only checked for shape,
 * since they're re-checked against each storefront it's added to; its photos must be this workspace's.
 */
export function parseSavedSection(value: unknown, storeId: string): SiteSection {
  const own = (v: unknown) => {
    const path = siteMedia(v);
    return path && !path.startsWith(`${storeId}/`) ? fail("Choose an image uploaded to this store.") : path;
  };
  const section = parseSection(value, {
    media: own,
    target: (v) => (v == null || v === "" ? null : typeof v === "string" && SAVED_TARGET.test(v) ? v : fail("A block's link is invalid.")),
    product: id,
    member: () => true,
  });
  if (section.videoPath && !section.videoPath.startsWith(`${storeId}/`)) fail("Choose a video uploaded to this store.");
  // Reviews belong to one storefront's products, so a block kept for any storefront goes without them.
  delete section.review;
  if (section.items) section.items = section.items.filter((item) => !item.review);
  return section;
}
/**
 * A saved block made ready for one storefront: a fresh id, and any link, button or product that this
 * storefront doesn't have falls back to the shop or is left out.
 */
export function adaptSection(section: SiteSection, site: StoreSite, newId: string): SiteSection {
  const valid = new Set([
    "home",
    "shop",
    ...(site.giftCards?.enabled ? ["gift-card"] : []),
    ...site.collections.map((c) => `collection:${c.id}`),
    ...site.pages.map((p) => `page:${p.id}`),
    ...site.productIds.map((p) => `product:${p}`),
    ...POLICY_TARGETS,
  ]);
  const { productId, productIds, button, link, items, ...rest } = section;
  const chosen = productIds?.filter((p) => site.productIds.includes(p));
  return {
    ...rest,
    id: newId,
    enabled: true,
    ...(button ? { button: { label: button.label, target: valid.has(button.target) ? button.target : "shop" } } : {}),
    // A text link to somewhere this storefront doesn't have (another page's block, say) is left out.
    ...(link && valid.has(link.target) ? { link } : {}),
    ...(productId && site.productIds.includes(productId) ? { productId } : {}),
    ...(chosen?.length ? { productIds: chosen } : {}),
    ...(items
      ? {
          items: items.map(({ target, ...item }) => ({
            ...item,
            ...(target && valid.has(target) ? { target } : {}),
          })),
        }
      : {}),
  };
}
export function parseSiteLook(value: unknown): SiteLook {
  const r = object(value),
    color = (key: string, name = key) =>
      typeof r[key] === "string" && /^#[0-9a-f]{6}$/i.test(r[key] as string)
        ? (r[key] as string).toLowerCase()
        : fail(`Choose a valid ${name} color.`);
  const look = {
    background: color("background"),
    surface: color("surface"),
    text: color("text"),
    muted: color("muted"),
    accent: color("accent"),
    ...(r.accent2 != null && { accent2: color("accent2", "second accent") }),
    font: r.font,
    bodyFont: r.bodyFont,
    radius: r.radius,
    layout: r.layout,
    columns: r.columns,
    imageRatio: r.imageRatio,
    ...(r.header !== undefined && { header: r.header }),
    ...(r.hero !== undefined && { hero: r.hero }),
    ...(r.footer != null && { footer: color("footer") }),
    ...(r.headingCase !== undefined && { headingCase: r.headingCase }),
    ...(r.headerLayout !== undefined && r.headerLayout !== "classic" && { headerLayout: r.headerLayout }),
    ...(r.stickyHeader === false && { stickyHeader: false as const }),
    ...(r.menuLine === true && { menuLine: true as const }),
    ...(r.announcementItalic === true && { announcementItalic: true as const }),
    ...(r.buttonArrows === false && { buttonArrows: false as const }),
    ...(r.footerLayout !== undefined && r.footerLayout !== "columns" && { footerLayout: r.footerLayout }),
    ...(r.pills !== undefined && r.pills !== "wrap" && { pills: r.pills }),
  };
  if (
    !SITE_FONTS.includes(r.font as never) ||
    !(SITE_BODY_FONTS as readonly string[]).includes(String(r.bodyFont)) ||
    !SITE_LAYOUTS.includes(r.layout as never) ||
    typeof r.columns !== "number" ||
    ![2, 3, 4].includes(r.columns) ||
    !["square", "portrait", "landscape"].includes(String(r.imageRatio)) ||
    !Number.isInteger(r.radius) ||
    Number(r.radius) < 0 ||
    Number(r.radius) > 40 ||
    (r.header !== undefined && !SITE_HEADERS.includes(r.header as never)) ||
    (r.hero !== undefined && !SITE_HEROES.includes(r.hero as never)) ||
    (r.headingCase !== undefined && !SITE_CASES.includes(r.headingCase as never)) ||
    (r.headerLayout !== undefined && !HEADER_LAYOUTS.includes(r.headerLayout as never)) ||
    (r.footerLayout !== undefined && !FOOTER_LAYOUTS.includes(r.footerLayout as never)) ||
    (r.pills !== undefined && !PILL_LAYOUTS.includes(r.pills as never)) ||
    [r.stickyHeader, r.menuLine, r.announcementItalic, r.buttonArrows].some((on) => on !== undefined && typeof on !== "boolean")
  )
    fail("Choose valid type, layout and corner settings.");
  if (
    contrastRatio(look.background, look.text) < 4.5 ||
    contrastRatio(look.surface, look.text) < 4.5 ||
    contrastRatio(look.background, look.muted) < 4.5 ||
    contrastRatio(look.surface, look.muted) < 4.5
  )
    fail(
      "Increase the contrast between your background and text colors so everyone can read your store.",
    );
  return look as SiteLook;
}
export function parseStoreSite(value: unknown): StoreSite {
  const r = object(value);
  if (r.version !== 1 || !["spotlight", "catalog"].includes(String(r.mode)))
    fail("Choose a single-product or multi-product store.");
  const ids = (v: unknown) =>
    unique(
      list(v, 500, "Product selections").map(id),
      (x) => x,
      "Selected products",
    );
  const media = siteMedia;
  const collections = unique(
    list(r.collections, 30, "Collections").map((entry) => {
      const c = object(entry);
      return {
        id: id(c.id),
        slug: slug(c.slug),
        name: text(c.name, 60, "Collection name", true),
        description: text(c.description, 400, "Collection description"),
        productIds: ids(c.productIds),
        ...(c.imagePath != null ? { imagePath: media(c.imagePath) } : {}),
        ...(() => { const seo = siteSeo(c.seo); return seo ? { seo } : {}; })(),
      };
    }),
    (x) => x.slug,
    "Collection addresses",
  );
  unique(collections, (x) => x.id, "Collection identifiers");
  const rawPages = list(r.pages, 12, "Pages");
  const textPages = unique(
    rawPages.map((entry) => {
      const p = object(entry);
      return {
        id: id(p.id),
        slug: slug(p.slug),
        title: text(p.title, 80, "Page title", true),
        body: text(p.body, 12000, "Page content"),
        ...(() => { const seo = siteSeo(p.seo); return seo ? { seo } : {}; })(),
      };
    }),
    (x) => x.slug,
    "Page addresses",
  );
  unique(textPages, (x) => x.id, "Page identifiers");
  const targets = [
    "home",
    "shop",
    "gift-card",
    ...collections.map((c) => `collection:${c.id}`),
    ...textPages.map((p) => `page:${p.id}`),
  ];
  const navigation = list(r.navigation, 10, "Navigation").map((entry) => {
    const n = object(entry);
    if (!targets.includes(String(n.target)))
      fail("A navigation link points to a missing collection or page.");
    return {
      label: text(n.label, 35, "Menu label", true),
      target: n.target as string,
    };
  });
  const productTargets = new Set(ids(r.productIds).map((p) => `product:${p}`));
  /** Links may also scroll to another block, but only one in the same list. */
  const target = (blocks: Set<string>) => (v: unknown) => {
    if (v == null || v === "") return null;
    const t = String(v);
    if (blocks.has(t)) return t;
    if (t.startsWith("section:")) fail("A link points to a block that isn't on the same page.");
    return targets.includes(t) || productTargets.has(t) || POLICY_TARGETS.includes(t) ? t : fail("A block's link points to a missing page, collection or product.");
  };
  const rules: Omit<SectionRules, "target"> = {
    media,
    member: (p) => productTargets.has(`product:${p}`),
    product: (v) => (productTargets.has(`product:${v}`) ? String(v) : fail("A spotlight block shows a product that isn't in this storefront.")),
  };
  const parseSections = (value: unknown, label: string) => {
    const entries = list(value, MAX_SECTIONS, label);
    const blocks = new Set(entries.map((entry) => `section:${object(entry).id}`));
    return unique(entries.map((entry) => parseSection(entry, { ...rules, target: target(blocks) })), (s) => s.id, "Section identifiers");
  };
  const sections = parseSections(r.sections, "Homepage sections");
  const pages = textPages.map((page, i): SitePage => {
    const raw = object(rawPages[i]);
    if (raw.sections == null) return page;
    try {
      return { ...page, sections: parseSections(raw.sections, "Page sections"), ...(raw.plain === true ? { plain: true as const } : {}) };
    } catch (error) {
      // Several pages can have blocks, so say which one needs fixing.
      if (error instanceof SiteError) fail(`${page.title}: ${error.message}`);
      throw error;
    }
  });
  // A profile row left blank is simply dropped.
  const social = (r.social == null ? [] : list(r.social, 8, "Social links")).flatMap((entry) => {
    const link = object(entry);
    const network = link.network as SocialNetwork;
    if (!Object.hasOwn(SOCIAL_NETWORKS, String(network))) fail("Choose a social network from the list.");
    const typed = text(link.url ?? "", 300, "Social link");
    if (!typed) return [];
    const url = socialUrl(network, typed);
    return url ? [{ network, url }] : fail(`Enter your ${SOCIAL_NETWORKS[network].label} profile address, like ${SOCIAL_NETWORKS[network].hosts[0]}/yourshop.`);
  });
  unique(social, (s) => s.network, "Social networks");
  const footerNote = r.footerNote == null ? "" : text(r.footerNote, 200, "Footer message");
  return {
    version: 1,
    mode: r.mode as StoreMode,
    ...(r.checkoutEnabled === false ? { checkoutEnabled: false as const } : {}),
    ...(typeof r.id === "string" ? { id: id(r.id) } : {}),
    productIds: ids(
      r.productIds ?? [
        ...new Set([
          ...ids(r.featuredIds),
          ...collections.flatMap((c) => c.productIds),
          ...(r.heroProductId ? [id(r.heroProductId)] : []),
        ]),
      ],
    ),
    logoPath: media(r.logoPath),
    ...(r.faviconPath ? { faviconPath: media(r.faviconPath) } : {}),
    heroImagePath: media(r.heroImagePath),
    name: text(r.name, 80, "Store name", true),
    description: text(r.description, 500, "Store description"),
    announcement: text(r.announcement, 180, "Announcement"),
    ...(r.search !== undefined && r.search !== null && r.search !== "page"
      ? { search: SEARCH_STYLES.find((style) => style === r.search) ?? fail("Choose one of the search styles.") }
      : {}),
    heroProductId: r.heroProductId === null ? null : id(r.heroProductId),
    featuredIds: ids(r.featuredIds),
    look: parseSiteLook(r.look),
    collections,
    pages,
    navigation,
    sections,
    ...(social.length ? { social } : {}),
    ...(footerNote ? { footerNote } : {}),
    ...(() => { const seo = siteSeo(r.seo); return seo ? { seo } : {}; })(),
    ...(() => {
      try {
        const googleVerification = parseGoogleVerification(r.googleVerification);
        return googleVerification ? { googleVerification } : {};
      } catch (error) {
        if (error instanceof SeoSettingsError) fail(error.message);
        throw error;
      }
    })(),
    ...(typeof r.template === "string" && /^[a-z][a-z-]{0,39}$/.test(r.template)
      ? { template: r.template }
      : {}),
    ...(r.countdown && typeof r.countdown === "object"
      ? (() => {
          const c = object(r.countdown);
          const endsAt = parseCountdownEnd(c.endsAt);
          if (endsAt === undefined) fail("Choose a countdown end within the next year.");
          return endsAt
            ? { countdown: { label: text(c.label, 80, "Countdown message"), endsAt } }
            : {};
        })()
      : {}),
    ...(r.giftCards && typeof r.giftCards === "object"
      ? (() => {
          const g = object(r.giftCards);
          const amounts = [...new Set(list(g.amounts, 6, "Gift card amounts").map((a) =>
            Number.isInteger(a) && (a as number) >= 500 && (a as number) <= 100_000 ? (a as number) : fail("Gift card amounts must be between 5 and 1,000."),
          ))].sort((a, b) => a - b);
          const currency = g.currency === "gbp" ? "gbp" : "usd";
          return { giftCards: { enabled: g.enabled === true && amounts.length > 0, amounts, currency } };
        })()
      : {}),
    ...(r.freeShipping
      ? (() => {
          try {
            const freeShipping = parseFreeShipping(r.freeShipping);
            return freeShipping ? { freeShipping } : {};
          } catch (error) {
            return fail(error instanceof FreeShippingError ? error.message : "Check the free shipping amount.");
          }
        })()
      : {}),
    ...(r.bagOffer && typeof r.bagOffer === "object"
      ? (() => {
          const o = object(r.bagOffer);
          return {
            bagOffer: {
              productId: id(o.productId),
              headline: text(o.headline, 80, "Bag offer line"),
            },
          };
        })()
      : {}),
  };
}
const PALETTES = [
  ["#faf7f0", "#efebe2", "#242d25", "#5d665e", "#406448"],
  ["#f3f0eb", "#e8e1d7", "#30251f", "#72635a", "#96533d"],
  ["#f5f6fa", "#e8ecf2", "#192334", "#576477", "#2d5189"],
  ["#13171b", "#22292f", "#f5f3ed", "#adb5bc", "#cde486"],
  ["#fff9f6", "#f6e9e2", "#382825", "#7d5f58", "#aa465d"],
  ["#f1f6f3", "#e1ebe6", "#18382e", "#526f63", "#23634a"],
  ["#f9f6fd", "#eee7f4", "#31213e", "#75657d", "#764d91"],
  ["#fcfaf3", "#eeeadb", "#353020", "#736a51", "#8a641e"],
];
const BRIEF_COLORS = {
  "warm ivory": "#faf3e5", ivory: "#fffff0", cream: "#fff4dd",
  "deep plum": "#43243f", plum: "#60365a", terracotta: "#ae523f",
  charcoal: "#24252a", "navy blue": "#192f52", navy: "#192f52",
  "sage green": "#829473", sage: "#829473", "forest green": "#26553d",
  "lime green": "#a4c640", burgundy: "#71243c", lavender: "#c8b7e4",
  blush: "#e8b2bc", sand: "#dec6a3", white: "#ffffff", black: "#181818",
};

function briefPalette(brief: string, palette: string[]) {
  const colorPattern = `(?:#[0-9a-f]{6}\\b|\\b(?:${Object.keys(BRIEF_COLORS).join("|")})\\b)`;
  const hex = (name: string) => name.startsWith("#") ? name : BRIEF_COLORS[name as keyof typeof BRIEF_COLORS];
  const specified = [...new Set((brief.match(new RegExp(colorPattern, "g")) ?? []).map(hex))];
  if (!specified.length) return palette;
  const role = (label: string) => {
    const match = brief.match(new RegExp(`\\b(?:${label})(?:\\s+colou?r)?\\s*[:=]\\s*(${colorPattern})|(${colorPattern})\\s+(?:as\\s+the\\s+)?(?:${label})\\b`));
    return match ? hex(match[1] ?? match[2]) : undefined;
  };
  const background = role("background") ?? specified.find((color) => contrastRatio(color, "#181818") >= 9) ?? "#faf8f3";
  const dark = contrastRatio(background, "#ffffff") > contrastRatio(background, "#181818");
  const surface = role("surface") ?? (dark ? background : background === "#ffffff" ? "#f6f4ef" : "#ffffff");
  const text = [role("text|type"), ...specified, "#26202a", "#ffffff", "#000000"].find((color) =>
    color && contrastRatio(background, color) >= 4.5 && contrastRatio(surface, color) >= 4.5);
  const accent = role("accent") ?? specified.find((color) => color !== background && color !== text) ?? text ?? specified[0];
  return text ? [background, surface, text, dark ? "#c9c3cb" : "#6d636c", accent] : palette;
}
/** A repeatable starting direction, composed from the merchant's own brief rather than a shared template. */
export function generateSiteLook(brief: string, seed = 0): SiteLook {
  const hash = [...brief].reduce(
    (n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0,
    seed,
  );
  const hints = brief.toLowerCase();
  const fontHints = hints.replace(/\bsans[ -]serif\b/g, "sans");
  const fontForRole = <T extends keyof typeof FONT_NAMES>(fonts: readonly T[], role: string) =>
    fonts.find((font) => {
      const name = FONT_NAMES[font].toLowerCase();
      return new RegExp(`\\b${name}\\s+(?:for\\s+(?:the\\s+)?)?(?:${role})\\b|\\b(?:${role})(?:\\s+font)?[\\s:=]+(?:in\\s+)?${name}\\b`).test(hints);
    });
  const serifBody = /\bserif\s+(?:body|paragraphs?|throughout)\b|\b(?:body|paragraphs?)[\s:=]+(?:in\s+)?serif\b/.test(fontHints);
  const serifHeadings = /\bserif\b/.test(fontHints) &&
    (!serifBody || /\bserif\s+(?:headings?|titles?|throughout)\b|\b(?:headings?|titles?)[\s:=]+(?:in\s+)?serif\b/.test(fontHints));
  const headingFont = fontForRole(SITE_FONTS, "headings?|titles?")
    ?? SITE_FONTS.find((font) => new RegExp(`\\b${FONT_NAMES[font].toLowerCase()}\\b`).test(hints)
      && (!serifHeadings || ["fraunces", "playfair", "cormorant", "dmserif"].includes(font)));
  const bodyFont = fontForRole(SITE_BODY_FONTS, "body|paragraphs?")
    ?? (/\blora\b/.test(hints) || serifBody ? "lora" : undefined);
  const choices = /skin|beauty|wellness|jewel|fashion/.test(hints)
    ? [1, 4, 6]
    : /pottery|ceramic|linen|home|garden|nature/.test(hints)
      ? [0, 1, 5, 7]
      : /tech|gaming|fitness|audio/.test(hints)
        ? [2, 3, 6]
        : /guide|template|software|resource|course/.test(hints)
          ? [0, 2, 3, 6]
          : PALETTES.map((_, i) => i);
  const [background, surface, text, paletteMuted, accent] =
    briefPalette(hints, PALETTES[choices[hash % choices.length]]);
  let muted = paletteMuted;
  for (
    let step = 1;
    step <= 10 &&
    (contrastRatio(background, muted) < 4.5 ||
      contrastRatio(surface, muted) < 4.5);
    step++
  ) {
    muted =
      "#" +
      [1, 3, 5]
        .map((offset) =>
          Math.round(
            parseInt(paletteMuted.slice(offset, offset + 2), 16) *
              (1 - step / 10) +
              (parseInt(text.slice(offset, offset + 2), 16) * step) / 10,
          )
            .toString(16)
            .padStart(2, "0"),
        )
        .join("");
  }
  return {
    background,
    surface,
    text,
    muted,
    accent,
    font: headingFont ?? (serifHeadings ? "playfair" : GENERATED_FONTS[(hash >>> 4) % GENERATED_FONTS.length]),
    bodyFont: bodyFont ?? (["inter", "manrope", "jakarta"] as const)[(hash >>> 6) % 3],
    radius: [0, 8, 18, 28][(hash >>> 8) % 4],
    layout: SITE_LAYOUTS[(hash >>> 10) % 4],
    columns: ([2, 3, 4] as const)[(hash >>> 12) % 3],
    imageRatio: (["square", "portrait", "landscape"] as const)[
      (hash >>> 14) % 3
    ],
  };
}
export function starterSite(
  name: string,
  mode: StoreMode,
  brief = "",
  seed = 0,
): StoreSite {
  return {
    version: 1,
    mode,
    name,
    description: brief,
    logoPath: null,
    heroImagePath: null,
    announcement: "",
    productIds: [],
    heroProductId: null,
    featuredIds: [],
    look: generateSiteLook(brief ? `${name} ${brief}` : name, seed),
    collections: [],
    pages: [],
    navigation: [
      { label: "Home", target: "home" },
      { label: "Shop", target: "shop" },
    ],
    sections: [
      {
        id: "welcome",
        type: "hero",
        enabled: true,
        title:
          mode === "catalog"
            ? `Discover ${name}.`
            : "One good idea. Made for you.",
        text: brief,
      },
      {
        id: "collections",
        type: "collections",
        enabled: mode === "catalog",
        title: "Find your favorites",
        text: "",
      },
      {
        id: "featured",
        type: "products",
        enabled: true,
        title: mode === "catalog" ? "The collection" : "Take a closer look",
        text: "",
      },
      {
        id: "story",
        type: "story",
        enabled: false,
        title: `Behind ${name}`,
        text: "",
      },
    ],
  };
}
function footerButton(look: SiteLook) {
  const panel = look.footer ?? look.surface;
  const ink = look.footer ? onAccent(look.footer) : look.text;
  return contrastRatio(look.accent, panel) >= 1.6
    ? { "--site-footer-button": look.accent, "--site-on-footer-button": onAccent(look.accent) }
    : { "--site-footer-button": ink, "--site-on-footer-button": panel };
}
export function siteVariables(look: SiteLook): Record<string, string> {
  return {
    "--site-bg": look.background,
    "--site-surface": look.surface,
    "--site-text": look.text,
    "--site-muted": look.muted,
    "--site-accent": look.accent,
    "--site-on-accent": onAccent(look.accent),
    ...(look.accent2 ? { "--site-accent-2": look.accent2 } : {}),
    "--site-radius": `${look.radius}px`,
    "--site-font": `var(--font-${look.font})`,
    // The heading font's real italic where it has one (app/s/[slug]/fonts.ts); others are slanted by the browser.
    "--site-font-italic": `var(--font-${look.font}-italic, var(--font-${look.font}))`,
    "--site-body": `var(--font-${look.bodyFont})`,
    "--site-columns": String(look.columns),
    "--site-footer": look.footer ?? look.surface,
    "--site-on-footer": look.footer ? onAccent(look.footer) : look.text,
    // Buttons on the footer-coloured newsletter panel: the accent, unless it would vanish into the panel.
    ...footerButton(look),
    "--site-case":
      look.headingCase === "lower"
        ? "lowercase"
        : look.headingCase === "upper"
          ? "uppercase"
          : "none",
    "--site-ratio":
      look.imageRatio === "portrait"
        ? "4/5"
        : look.imageRatio === "landscape"
          ? "4/3"
          : "1",
  };
}
export function siteLink(target: string, site: StoreSite, base: string) {
  if (target === "home") return base || "/";
  if (target === "gift-card") return `${base}/gift-card`;
  if (target === "shop")
    return site.mode === "spotlight"
      ? `${base || "/"}#products`
      : `${base}/shop`;
  const [kind, id] = target.split(":");
  if (kind === "policy") return `${base}/${id}`;
  const entry =
    kind === "collection"
      ? site.collections.find((c) => c.id === id)
      : site.pages.find((p) => p.id === id);
  return entry
    ? `${base}/${kind === "collection" ? "collections" : "pages"}/${entry.slug}`
    : base || "/";
}

export const siteMediaSrc = (path: string) =>
  `/api/site-media?path=${encodeURIComponent(path)}`;

/** Keep automatic copy in step with the brief, while preserving words the merchant has edited. */
export function updateSiteDraft(
  current: StoreSite,
  update: Partial<StoreSite>,
): StoreSite {
  const next = { ...current, ...update };
  if (
    !update.sections &&
    (update.name !== undefined ||
      update.mode !== undefined ||
      update.description !== undefined)
  ) {
    next.sections = current.sections.map((section) =>
      section.type !== "hero"
        ? section
        : {
            ...section,
            title:
              section.title === `Discover ${current.name}.` ||
              section.title === "One good idea. Made for you."
                ? next.mode === "catalog"
                  ? `Discover ${next.name}.`
                  : "One good idea. Made for you."
                : section.title,
            text:
              section.text === current.description
                ? next.description
                : section.text,
          },
    );
  }
  return next;
}
