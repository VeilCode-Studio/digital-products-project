// Shared by the Pinterest server code (lib/pinterest.ts) and its admin screens. No server imports.
//
// Every list here was checked against Pinterest's API (v5 OpenAPI description and live responses,
// 19 Dec 2026). Trends values are RELATIVE search interest (0–100 against the peak of the period), never
// search volume, and growth is Pinterest's own week/month/year percentage.

/** Regions the keyword Trends endpoint accepts (its 400 error lists exactly these). */
export const TREND_REGIONS = [
  "US", "CA", "GB+IE", "DE", "DE+AT+CH", "FR", "ES", "IT", "IT+ES+PT+GR+MT", "NL+BE+LU", "SE+DK+FI+NO",
  "PL+RO+HU+SK+CZ", "CY+CZ+GR+HU+MT+PL+RO+SK", "AU+NZ", "BR", "MX", "AR", "CO", "MX+AR+CO+CL", "CR+DO+EC+GT+PE",
  "KR", "MY", "PH", "TH", "TR", "EG", "AE+KW+QA+OM+BH+EG+IQ+DZ", "IL+NG+PK+ZA+TR+MA",
] as const;
export type TrendRegion = (typeof TREND_REGIONS)[number];
export const REGION_LABELS: Record<TrendRegion, string> = {
  US: "United States", CA: "Canada", "GB+IE": "UK and Ireland", DE: "Germany", "DE+AT+CH": "Germany, Austria, Switzerland",
  FR: "France", ES: "Spain", IT: "Italy", "IT+ES+PT+GR+MT": "Southern Europe", "NL+BE+LU": "Benelux", "SE+DK+FI+NO": "Nordics",
  "PL+RO+HU+SK+CZ": "Central Europe", "CY+CZ+GR+HU+MT+PL+RO+SK": "Central and Southern Europe", "AU+NZ": "Australia and New Zealand",
  BR: "Brazil", MX: "Mexico", AR: "Argentina", CO: "Colombia", "MX+AR+CO+CL": "Spanish-speaking Latin America",
  "CR+DO+EC+GT+PE": "Central America and Andes", KR: "South Korea", MY: "Malaysia", PH: "Philippines", TH: "Thailand",
  TR: "Türkiye", EG: "Egypt", "AE+KW+QA+OM+BH+EG+IQ+DZ": "Middle East and North Africa", "IL+NG+PK+ZA+TR+MA": "Israel, Nigeria, Pakistan, South Africa, Türkiye, Morocco",
};
/** Product-category trends cover fewer markets. */
export const CATEGORY_REGIONS = ["US", "GB+IE", "CA"] as const;
export type CategoryRegion = (typeof CATEGORY_REGIONS)[number];

export const TREND_TYPES = ["growing", "monthly", "yearly", "seasonal"] as const;
export type TrendType = (typeof TREND_TYPES)[number];
export const TREND_TYPE_LABELS: Record<TrendType, { label: string; hint: string }> = {
  growing: { label: "Growing", hint: "Rising fastest over the last quarter" },
  monthly: { label: "This month", hint: "Most searched this month" },
  yearly: { label: "This year", hint: "Most searched over the year" },
  seasonal: { label: "Seasonal", hint: "Come back around the same time each year" },
};
export const TREND_INTERESTS = [
  "animals", "architecture", "art", "beauty", "childrens_fashion", "design", "diy_and_crafts", "education", "electronics",
  "entertainment", "event_planning", "finance", "food_and_drinks", "gardening", "health", "home_decor", "mens_fashion",
  "parenting", "quotes", "sport", "travel", "vehicles", "wedding", "womens_fashion",
] as const;
export type TrendInterest = (typeof TREND_INTERESTS)[number];
export const TREND_GENDERS = ["female", "male", "unknown"] as const;
export const TREND_AGES = ["18-24", "25-34", "35-44", "45-49", "50-54", "55-64", "65+"] as const;
export const CATEGORY_VERTICALS = ["FASHION", "HOME_DECOR", "BEAUTY"] as const;
export const CATEGORY_GENDERS = ["FEMALE", "MALE", "UNSPECIFIED"] as const;
export const ENGAGEMENT_TYPES = ["ENGAGEMENT", "OUTBOUND_CLICK", "SAVE"] as const;
export const LOOKBACK_WINDOWS = [90, 180, 365, 730] as const;
export const AUDIENCE_TYPES = ["YOUR_TOTAL_AUDIENCE", "YOUR_ENGAGED_AUDIENCE", "PINTEREST_TOTAL_AUDIENCE"] as const;
export type AudienceType = (typeof AUDIENCE_TYPES)[number];
export const AUDIENCE_LABELS: Record<AudienceType, string> = {
  YOUR_TOTAL_AUDIENCE: "Your total audience",
  YOUR_ENGAGED_AUDIENCE: "Your engaged audience",
  PINTEREST_TOTAL_AUDIENCE: "Everyone on Pinterest",
};

export const humanize = (key: string) => key.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** Pinterest reports 10001 when a keyword rose from (almost) nothing, so a percentage would mislead. */
export const NEW_FROM_ZERO = 10001;
export function growthLabel(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  if (value >= NEW_FROM_ZERO) return "New";
  return `${value > 0 ? "+" : ""}${value}%`;
}
export const growthTitle = (value: number | null | undefined) =>
  value !== null && value !== undefined && value >= NEW_FROM_ZERO ? "Rose from almost no searches, so Pinterest doesn't give a percentage" : undefined;

export type Demographics = { gender?: Record<string, number>; age?: Record<string, number> };
export type KeywordTrend = {
  keyword: string; wow: number | null; mom: number | null; yoy: number | null;
  /** Weekly relative interest, oldest first. */
  series: { date: string; value: number }[];
  predicted: { date: string; value: number }[];
  demographics: Demographics | null;
};
export type CategoryTrend = { category: string; label: string; relativeVolume: number | null; mom: number | null; verticals: string[]; engagement: string };
export type CategoryDetail = {
  category: string; label: string; series: { date: string; value: number }[]; predicted: { date: string; value: number }[];
  relatedSearches: string[]; demographics: Demographics | null; highlights: Record<string, number | string | null>;
};
export type FeaturedTopic = { id: string; title: string; description: string; images: string[] };
export type TrendResult<T> = { items: T[]; region: string; retrievedAt: string; source: string };

export type AudienceValue = { key: string; name: string; ratio: number | null };
export type AudienceInsight = {
  type: string; date: string | null; size: number | null; sizeIsUpperBound: boolean;
  categories: (AudienceValue & { index: number | null; subcategories: (AudienceValue & { index: number | null })[] })[];
  demographics: Record<"ages" | "genders" | "devices" | "countries" | "metros", AudienceValue[]>;
};

// ---------- Print-on-demand product types ----------
// What a trend could become in a print-on-demand store. `words` match a keyword; `categories` are
// Pinterest's shopping product categories for the same thing; `printful` is the word to search
// Printful's catalogue with; `cj` the CJdropshipping search.
export type ProductType = { key: string; label: string; words: string[]; categories: string[]; printful: string; cj: string };
export const PRODUCT_TYPES: ProductType[] = [
  { key: "tshirt", label: "T-shirts", words: ["shirt", "tee", "t-shirt", "tshirt", "graphic tee"], categories: ["T_SHIRTS", "BUTTON_DOWN_SHIRTS"], printful: "t-shirt", cj: "t-shirt" },
  { key: "hoodie", label: "Hoodies and sweatshirts", words: ["hoodie", "sweatshirt", "crewneck", "pullover"], categories: ["SWEATSHIRTS_AND_HOODIES", "SWEATERS_AND_CARDIGANS"], printful: "hoodie", cj: "hoodie" },
  { key: "mug", label: "Mugs and drinkware", words: ["mug", "cup", "tumbler", "coffee", "tea", "drinkware", "bottle"], categories: ["COFFEE_AND_TEA_CUPS", "DRINKWARE"], printful: "mug", cj: "mug" },
  { key: "poster", label: "Posters and prints", words: ["poster", "print", "wall art", "art print", "gallery wall", "artwork"], categories: ["POSTERS_PRINTS_AND_VISUAL_ARTWORK", "ARTWORK"], printful: "poster", cj: "poster" },
  { key: "canvas", label: "Canvas prints", words: ["canvas", "painting", "wall decor"], categories: ["ARTWORK", "POSTERS_PRINTS_AND_VISUAL_ARTWORK"], printful: "canvas", cj: "canvas painting" },
  { key: "tote", label: "Tote bags", words: ["tote", "bag", "shopping bag"], categories: ["SHOPPING_TOTES", "HANDBAGS"], printful: "tote", cj: "tote bag" },
  { key: "phone", label: "Phone cases", words: ["phone case", "iphone case", "case"], categories: [], printful: "phone case", cj: "phone case" },
  { key: "pillow", label: "Pillows and blankets", words: ["pillow", "cushion", "blanket", "throw"], categories: ["THROW_PILLOWS", "PILLOWCASES_AND_SHAMS", "BLANKETS"], printful: "pillow", cj: "pillow cover" },
  { key: "hat", label: "Hats", words: ["hat", "cap", "beanie", "bucket hat"], categories: ["HATS"], printful: "hat", cj: "hat" },
  { key: "sticker", label: "Stickers", words: ["sticker", "decal", "laptop"], categories: ["HOME_DECOR_DECALS"], printful: "sticker", cj: "sticker" },
  { key: "candle", label: "Candles", words: ["candle"], categories: ["CANDLES", "CANDLE_HOLDERS"], printful: "candle", cj: "candle" },
  { key: "ornament", label: "Ornaments and seasonal decor", words: ["ornament", "christmas decor", "holiday decor", "stocking"], categories: ["SEASONAL_AND_HOLIDAY_DECORATIONS"], printful: "ornament", cj: "christmas ornament" },
];
/** Themes print-on-demand sells well when no product word is in the keyword (by Pinterest interest). */
const THEMED_DEFAULTS: Partial<Record<TrendInterest, string[]>> = {
  quotes: ["tshirt", "mug", "poster"], art: ["poster", "canvas", "tote"], design: ["poster", "canvas", "pillow"],
  home_decor: ["poster", "canvas", "pillow"], animals: ["tshirt", "mug", "sticker"], travel: ["poster", "tote", "mug"],
  event_planning: ["tshirt", "tote", "mug"], wedding: ["tote", "mug", "poster"], parenting: ["tshirt", "mug", "poster"],
  food_and_drinks: ["mug", "tote", "poster"], sport: ["tshirt", "hoodie", "hat"], entertainment: ["tshirt", "poster", "sticker"],
  womens_fashion: ["tshirt", "hoodie", "tote"], mens_fashion: ["tshirt", "hoodie", "hat"], gardening: ["tote", "tshirt", "mug"],
  diy_and_crafts: ["tote", "tshirt", "sticker"],
};

const normal = (text: string) => ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;

/**
 * Product types that fit a keyword, each with the reason it was chosen. A type the keyword names comes
 * first; otherwise the interest filter's usual print-on-demand formats, said to be a suggestion.
 */
export function productFits(keyword: string, interest?: string | null): { type: ProductType; reason: string }[] {
  const text = normal(keyword);
  const named = PRODUCT_TYPES.filter((type) => type.words.some((word) => text.includes(normal(word))));
  if (named.length) return named.slice(0, 3).map((type) => ({ type, reason: `The search itself names ${type.label.toLowerCase()}.` }));
  const defaults = interest && interest in THEMED_DEFAULTS ? THEMED_DEFAULTS[interest as TrendInterest]! : ["tshirt", "mug", "poster"];
  return defaults.map((key) => PRODUCT_TYPES.find((type) => type.key === key)!).map((type) => ({
    type, reason: interest ? `A common format for ${humanize(interest).toLowerCase()} designs; a suggestion, not a measured fit.` : "A common print-on-demand format for a design on this theme; a suggestion, not a measured fit.",
  }));
}
export const productTypesForCategory = (category: string) => PRODUCT_TYPES.filter((type) => type.categories.includes(category));

// ---------- Intellectual property ----------
// Names that are usually trademarks or protected characters. A match isn't a legal answer; it's a prompt
// to stop and check before making anything. The admin always shows the general warning too.
const PROTECTED = [
  "disney", "marvel", "pixar", "star wars", "harry potter", "hogwarts", "pokemon", "pokémon", "nintendo", "mario", "zelda",
  "barbie", "hello kitty", "sanrio", "bluey", "peppa", "paw patrol", "sesame street", "looney tunes", "snoopy", "peanuts",
  "taylor swift", "eras tour", "beyonce", "bts", "nfl", "nba", "mlb", "nhl", "fifa", "olympic", "super bowl", "nike", "adidas",
  "gucci", "chanel", "louis vuitton", "stanley cup", "stanley tumbler", "coca cola", "starbucks", "lego", "minecraft", "fortnite",
  "roblox", "squishmallow", "grinch", "elf on the shelf", "stranger things", "wednesday addams", "spiderman",
  "spider-man", "batman", "superman", "frozen elsa", "encanto", "moana", "lilo and stitch", "winnie the pooh", "care bears",
  "dc comics", "studio ghibli", "totoro", "sonic the hedgehog", "kardashian", "labubu", "bratz", "my little pony",
];
export function protectedTerms(keyword: string) {
  const text = normal(keyword);
  return PROTECTED.filter((term) => text.includes(normal(term)));
}

// ---------- Seasonality ----------
/**
 * What last year's curve says about the coming weeks. The series ends this week, so its first points
 * are the same weeks one year ago; their average against the latest four weeks is a plain comparison,
 * shown as such, never a forecast.
 */
export function seasonalNote(series: { date: string; value: number }[]) {
  if (series.length < 20) return null;
  const recent = series.slice(-4).reduce((sum, p) => sum + p.value, 0) / 4;
  const ahead = series.slice(0, 8);
  const aheadAvg = ahead.reduce((sum, p) => sum + p.value, 0) / ahead.length;
  const peak = series.reduce((best, p) => (p.value > best.value ? p : best), series[0]);
  if (!peak.value) return null;
  const direction = recent === 0 && aheadAvg === 0 ? "flat" : aheadAvg > recent * 1.15 ? "higher" : aheadAvg < recent * 0.85 ? "lower" : "similar";
  return { peak: peak.date, direction, recent: Math.round(recent), ahead: Math.round(aheadAvg) } as const;
}

// ---------- Settings ----------
export const PIN_TITLE_MAX = 100, PIN_DESCRIPTION_MAX = 800, PIN_ALT_MAX = 500;
export const VERIFY_CODE = /^[A-Za-z0-9]{8,64}$/;
export const TAG_ID = /^\d{10,16}$/;
export const AD_ACCOUNT_ID = /^\d{6,20}$/;
/** The tag snippet Pinterest gives is `<meta name="p:domain_verify" content="…"/>`; accept it pasted whole. */
export function verifyCodeFrom(raw: string) {
  const trimmed = raw.trim();
  const fromTag = /content\s*=\s*["']([^"']+)["']/i.exec(trimmed)?.[1];
  return (fromTag ?? trimmed).trim();
}

export const PIN_STATUS_LABELS: Record<string, string> = {
  draft: "Draft", scheduled: "Approved, scheduled", publishing: "Publishing", published: "Published", failed: "Failed", cancelled: "Cancelled",
};
export const PIN_STYLES = ["card", "photo", "headline"] as const;
export type PinStyle = (typeof PIN_STYLES)[number];
export const PIN_STYLE_LABELS: Record<PinStyle, string> = { card: "Card: photo, name and price", photo: "Full photo with a title band", headline: "Big headline with a photo" };
