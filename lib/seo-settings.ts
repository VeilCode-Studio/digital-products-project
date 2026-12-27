// Search and sharing settings an owner can set on a storefront's home page, each collection and
// content page, and each product: the title and description Google shows, the photo a shared link
// shows, and whether the page appears in search at all. Every field is optional: left empty, the page
// uses the automatic text from its name, tagline and first photo (lib/storefront-seo.ts), so stores
// are search-ready without touching any of this. The same checks run in the editors (seoChecks).
import { pageText } from "./page-sections";
import type { StoreSite } from "./store-site";

export type SeoSettings = {
  /** The whole title as Google shows it; the brand isn't added on top. */
  title?: string;
  description?: string;
  /** A stored photo path from the same store or product. */
  image?: string;
  /** Asks search engines to leave the page out (noindex); it also leaves the sitemap. */
  hidden?: boolean;
};

/** What Google shows before cutting off: about 60 characters of title and 155 of description. */
export const SEO_LENGTH = { title: 60, description: 155 } as const;
const MAX = { title: 90, description: 320 } as const;

/** Plain text for a description: markdown marks and extra spaces gone, cut at a word near `max`. */
export function snippet(text: string | null | undefined, max = 155) {
  const plain = (text ?? "").replace(/[#*_>`~[\]]/g, "").replace(/\s+/g, " ").trim();
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max * 0.6)).replace(/[\s,;:.-]+$/, "")}…`;
}

/** A storefront home page's title: the brand's name, plus its description's first sentence when short enough. */
export function homeTitle(name: string, description: string) {
  const first = description.split(/(?<=[.!?])\s/)[0]?.replace(/[.!]$/, "").trim() ?? "";
  return first && name.length + first.length <= 62 && first.toLowerCase() !== name.toLowerCase() ? `${name} | ${first}` : name;
}

export class SeoSettingsError extends Error {}

/** Google's HTML verification file, e.g. "google1a2b3c4d5e6f7a8b.html". */
export const GOOGLE_FILE = /^google[0-9a-z]{6,64}\.html$/;

/**
 * The code Google Search Console gives to prove an owner controls an address. Owners paste either
 * the HTML tag (or just its content), or the name of the HTML file; both are kept as typed by Google.
 * Returns "" when empty.
 */
export function parseGoogleVerification(value: unknown): string {
  if (value == null) return "";
  if (typeof value !== "string") throw new SeoSettingsError("Paste the code from Google Search Console.");
  const text = value.trim();
  if (!text) return "";
  const file = /(google[0-9a-z]{6,64}\.html)\s*$/i.exec(text)?.[1].toLowerCase();
  if (file && GOOGLE_FILE.test(file)) return file;
  const content = /content\s*=\s*["']([^"']+)["']/i.exec(text)?.[1] ?? text;
  if (/^[A-Za-z0-9_-]{20,100}$/.test(content)) return content;
  throw new SeoSettingsError("That doesn't look like a Google verification code. Copy the whole HTML tag, or the HTML file's name.");
}

function clean(value: unknown, max: number, label: string) {
  if (value == null || value === "") return "";
  if (typeof value !== "string" || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value))
    throw new SeoSettingsError(`${label} must be plain text.`);
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length > max) throw new SeoSettingsError(`${label} must be ${max} characters or fewer.`);
  return text;
}

/**
 * Validates stored or submitted settings. `image` checks the photo belongs to this store (and
 * returns it, or throws). Returns undefined when nothing is set, so documents stay small.
 */
export function parseSeo(value: unknown, image: (path: unknown) => string): SeoSettings | undefined {
  if (value == null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) throw new SeoSettingsError("Search settings must be an object.");
  const raw = value as Record<string, unknown>;
  const title = clean(raw.title, MAX.title, "Search title");
  const description = clean(raw.description, MAX.description, "Search description");
  const photo = raw.image == null || raw.image === "" ? "" : image(raw.image);
  const settings: SeoSettings = {
    ...(title ? { title } : {}),
    ...(description ? { description } : {}),
    ...(photo ? { image: photo } : {}),
    ...(raw.hidden === true ? { hidden: true } : {}),
  };
  return Object.keys(settings).length ? settings : undefined;
}

/** A page's settings with its automatic text filled in where the owner left a field empty. */
export function effectiveSeo(seo: SeoSettings | undefined, auto: { title: string; description: string }) {
  return {
    title: seo?.title || auto.title,
    description: seo?.description || auto.description,
    custom: { title: !!seo?.title, description: !!seo?.description },
    hidden: !!seo?.hidden,
  };
}

/** One page as the checks see it. `where` tells the editor which settings to open. */
export type SeoPage = {
  label: string;
  where: string;
  title: string;
  description: string;
  hidden?: boolean;
  /** Photos on the page that have no description for people using screen readers, and for image search. */
  photosWithoutAlt?: number;
};
export type SeoIssue = { where: string; level: "fix" | "tip"; message: string };

/** Plain-language problems Google would mind, most important first. */
export function seoChecks(pages: SeoPage[]): SeoIssue[] {
  const issues: SeoIssue[] = [];
  const titles = new Map<string, SeoPage[]>();
  for (const page of pages) {
    if (page.hidden) continue;
    const key = page.title.trim().toLowerCase();
    titles.set(key, [...(titles.get(key) ?? []), page]);
  }
  for (const same of titles.values())
    if (same.length > 1)
      for (const page of same)
        issues.push({ where: page.where, level: "fix", message: `${page.label} has the same search title as ${same.filter((p) => p !== page).map((p) => p.label).join(", ")}. Give each page its own title so Google can tell them apart.` });
  for (const page of pages) {
    if (page.hidden) {
      issues.push({ where: page.where, level: "tip", message: `${page.label} is hidden from search. Turn “Show in search results” back on if you want shoppers to find it on Google.` });
      continue;
    }
    if (!page.description.trim())
      issues.push({ where: page.where, level: "fix", message: `${page.label} has no description, so Google will pick some text from the page. Write one or two sentences that make people want to click.` });
    else if (page.description.length > SEO_LENGTH.description)
      issues.push({ where: page.where, level: "tip", message: `${page.label}'s description is ${page.description.length} characters; Google usually shows about ${SEO_LENGTH.description}, so put the important words first.` });
    if (page.title.length > SEO_LENGTH.title)
      issues.push({ where: page.where, level: "tip", message: `${page.label}'s search title is ${page.title.length} characters; Google usually shows about ${SEO_LENGTH.title}, so it may be cut off.` });
    else if (page.title.trim().length < 15)
      issues.push({ where: page.where, level: "tip", message: `${page.label}'s search title is very short. Add what you sell, like “Linen shirts | Your brand”.` });
    if (page.photosWithoutAlt)
      issues.push({ where: page.where, level: "fix", message: `${page.photosWithoutAlt === 1 ? "1 photo" : `${page.photosWithoutAlt} photos`} on ${page.label} ${page.photosWithoutAlt === 1 ? "has" : "have"} no description. Describe what each one shows; it helps image search and shoppers using screen readers.` });
  }
  return issues.sort((a, b) => (a.level === b.level ? 0 : a.level === "fix" ? -1 : 1));
}

/** A storefront page the owner can give its own search settings, with the text it uses otherwise. */
export type StorefrontSeoPage = {
  where: string; label: string; path: string;
  auto: { title: string; description: string };
  seo?: SeoSettings;
};

/** The storefront's home page, collections and content pages, as the pages render their metadata. */
export function storefrontSeoPages(site: Pick<StoreSite, "name" | "description" | "seo" | "collections" | "pages">): StorefrontSeoPage[] {
  return [
    { where: "home", label: "Home page", path: "", auto: { title: homeTitle(site.name, site.description), description: snippet(site.description) }, seo: site.seo },
    ...site.collections.map((c) => ({
      where: `collection:${c.id}`, label: `Collection “${c.name}”`, path: `/collections/${c.slug}`,
      auto: { title: `${c.name} | ${site.name}`, description: snippet(c.description || `Shop the ${c.name} collection from ${site.name}.`) },
      seo: c.seo,
    })),
    ...site.pages.map((p) => ({
      where: `page:${p.id}`, label: `Page “${p.title}”`, path: `/pages/${p.slug}`,
      auto: { title: `${p.title} | ${site.name}`, description: snippet(pageText(p) || site.description) },
      seo: p.seo,
    })),
  ];
}
