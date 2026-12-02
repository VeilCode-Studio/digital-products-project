import { parseCountdownEnd } from "./countdown-time";
import { contrastRatio, onAccent } from "./color-contrast";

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
};
export const SITE_HEADERS = ["bar", "floating"] as const;
export const SITE_HEROES = ["split", "full", "framed"] as const;
export const SITE_CASES = ["normal", "lower", "upper"] as const;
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
/** Layouts a block can choose: photo side for "feature", tile pattern for "gallery". */
export const BLOCK_LAYOUTS = ["left", "right", "grid", "mosaic"] as const;
export const MAX_BLOCK_ITEMS = 12;
export type SiteCollection = {
  id: string;
  slug: string;
  name: string;
  description: string;
  productIds: string[];
  /** The collection's tile photo; without one the tile shows its first product's photo. */
  imagePath?: string | null;
};
export type SitePage = {
  id: string;
  slug: string;
  title: string;
  body: string;
};
export type SiteSection = {
  id: string;
  type: (typeof SECTION_TYPES)[number];
  enabled: boolean;
  title: string;
  text: string;
  /** A photo for blocks that show one (story, banner, feature). */
  imagePath?: string | null;
  tone?: (typeof BLOCK_TONES)[number];
  spacing?: (typeof BLOCK_SPACING)[number];
  align?: (typeof BLOCK_ALIGN)[number];
  layout?: (typeof BLOCK_LAYOUTS)[number];
  /** A call to action; target is a menu target (home, shop, collection:, page:) or product:<id>. */
  button?: { label: string; target: string } | null;
  /** The product a spotlight block shows. */
  productId?: string | null;
  /** Repeating content: gallery tiles, customer quotes, questions, numbers. */
  items?: SiteSectionItem[];
};
/** One entry in a repeating block. What title and text mean depends on the block (see BLOCKS in the studio). */
export type SiteSectionItem = { title: string; text: string; imagePath?: string | null; target?: string | null };
export type StoreSite = {
  id?: string;
  productIds: string[];
  version: 1;
  mode: StoreMode;
  name: string;
  description: string;
  logoPath: string | null;
  heroImagePath: string | null;
  announcement: string;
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
  /** Gift cards sold on this storefront (lib/gift-cards.ts): amounts in the smallest currency unit. */
  giftCards?: { enabled: boolean; amounts: number[]; currency: string } | null;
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
  variants: {
    id: string;
    label: string;
    price: number;
    image: string | null;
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
export function parseSiteLook(value: unknown): SiteLook {
  const r = object(value),
    color = (key: string) =>
      typeof r[key] === "string" && /^#[0-9a-f]{6}$/i.test(r[key] as string)
        ? (r[key] as string).toLowerCase()
        : fail(`Choose a valid ${key} color.`);
  const look = {
    background: color("background"),
    surface: color("surface"),
    text: color("text"),
    muted: color("muted"),
    accent: color("accent"),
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
    (r.headingCase !== undefined && !SITE_CASES.includes(r.headingCase as never))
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
    fail("Choose a Spotlight or Catalog store.");
  const ids = (v: unknown) =>
    unique(
      list(v, 500, "Product selections").map(id),
      (x) => x,
      "Selected products",
    );
  const media = (v: unknown) =>
    v == null
      ? null
      : typeof v === "string" &&
          /^[0-9a-f-]{36}\/site\/[0-9a-f-]{36}\.(jpg|png|webp|avif)$/.test(v)
        ? v
        : fail("Choose an image uploaded to this store.");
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
      };
    }),
    (x) => x.slug,
    "Collection addresses",
  );
  unique(collections, (x) => x.id, "Collection identifiers");
  const pages = unique(
    list(r.pages, 12, "Pages").map((entry) => {
      const p = object(entry);
      return {
        id: id(p.id),
        slug: slug(p.slug),
        title: text(p.title, 80, "Page title", true),
        body: text(p.body, 12000, "Page content"),
      };
    }),
    (x) => x.slug,
    "Page addresses",
  );
  unique(pages, (x) => x.id, "Page identifiers");
  const targets = [
    "home",
    "shop",
    "gift-card",
    ...collections.map((c) => `collection:${c.id}`),
    ...pages.map((p) => `page:${p.id}`),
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
  const target = (v: unknown) => {
    if (v == null || v === "") return null;
    const t = String(v);
    return targets.includes(t) || productTargets.has(t) ? t : fail("A block's link points to a missing page, collection or product.");
  };
  const pick = <T extends readonly string[]>(v: unknown, options: T, label: string): T[number] | undefined =>
    v == null ? undefined : options.includes(v as string) ? (v as T[number]) : fail(`Choose a valid ${label}.`);
  const blockOptions = (s: Record<string, unknown>) => {
    const tone = pick(s.tone, BLOCK_TONES, "block background");
    const spacing = pick(s.spacing, BLOCK_SPACING, "block spacing");
    const align = pick(s.align, BLOCK_ALIGN, "block alignment");
    const layout = pick(s.layout, BLOCK_LAYOUTS, "block layout");
    const b = s.button == null ? null : object(s.button);
    const button = b && text(b.label, 40, "Button label").trim() ? { label: text(b.label, 40, "Button label"), target: target(b.target) ?? "shop" } : null;
    const productId = s.productId == null || s.productId === "" ? null : productTargets.has(`product:${s.productId}`) ? String(s.productId) : fail("A spotlight block shows a product that isn't in this storefront.");
    const items = s.items == null ? undefined : list(s.items, MAX_BLOCK_ITEMS, "Block items").map((entry) => {
      const item = object(entry);
      return {
        title: text(item.title, 160, "Item title"),
        text: text(item.text, 1000, "Item text"),
        ...(item.imagePath != null ? { imagePath: media(item.imagePath) } : {}),
        ...(item.target != null && item.target !== "" ? { target: target(item.target) } : {}),
      };
    });
    return {
      ...(tone && tone !== "plain" ? { tone } : {}),
      ...(spacing && spacing !== "normal" ? { spacing } : {}),
      ...(align && align !== "left" ? { align } : {}),
      ...(layout ? { layout } : {}),
      ...(button ? { button } : {}),
      ...(productId ? { productId } : {}),
      ...(items ? { items } : {}),
    };
  };
  const sections = unique(
    list(r.sections, 16, "Homepage sections").map((entry) => {
      const s = object(entry);
      if (
        !SECTION_TYPES.includes(s.type as never) ||
        typeof s.enabled !== "boolean"
      )
        fail("A homepage section is invalid.");
      return {
        id: id(s.id),
        type: s.type as SiteSection["type"],
        enabled: s.enabled as boolean,
        title: text(s.title, 160, "Section title"),
        text: text(s.text, 1800, "Section text"),
        ...(s.imagePath != null ? { imagePath: media(s.imagePath) } : {}),
        ...blockOptions(s),
      };
    }),
    (s) => s.id,
    "Section identifiers",
  );
  return {
    version: 1,
    mode: r.mode as StoreMode,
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
    heroImagePath: media(r.heroImagePath),
    name: text(r.name, 80, "Store name", true),
    description: text(r.description, 500, "Store description"),
    announcement: text(r.announcement, 180, "Announcement"),
    heroProductId: r.heroProductId === null ? null : id(r.heroProductId),
    featuredIds: ids(r.featuredIds),
    look: parseSiteLook(r.look),
    collections,
    pages,
    navigation,
    sections,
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
/** A repeatable starting direction, composed from the merchant's own brief rather than a shared template. */
export function generateSiteLook(brief: string, seed = 0): SiteLook {
  const hash = [...brief].reduce(
    (n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0,
    seed,
  );
  const hints = brief.toLowerCase();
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
    PALETTES[choices[hash % choices.length]];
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
    font: GENERATED_FONTS[(hash >>> 4) % GENERATED_FONTS.length],
    bodyFont: ["inter", "manrope", "jakarta"][
      (hash >>> 6) % 3
    ] as SiteLook["bodyFont"],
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
    look: generateSiteLook(name + brief, seed),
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
    "--site-radius": `${look.radius}px`,
    "--site-font": `var(--font-${look.font})`,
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
