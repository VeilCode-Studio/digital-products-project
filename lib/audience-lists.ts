// Who an email campaign goes to. Every subscriber who agreed to marketing emails is sorted two ways,
// from how they signed up and what they bought or put in a bag:
//   product lists  digital and/or physical; "other" when they have no tie to a product yet
//   brands         the storefronts they are tied to, or "standalone" for products outside any storefront
// A campaign picks lists and, optionally, brands; someone matching more than once still gets it once.
// Pure, so the campaign editor counts exactly what sending will reach.

export const AUDIENCE_LISTS = ["digital", "physical", "other"] as const;
export type AudienceList = (typeof AUDIENCE_LISTS)[number];
/** Products sold outside any storefront: the workspace's own shop. */
export const STANDALONE = "standalone";
/** A campaign's audience. null on a campaign means everyone, as campaigns did before lists existed. */
export type Audience = { lists: AudienceList[]; buyersOnly: boolean; brands?: string[] };
export type Segment = { digital: boolean; physical: boolean; buyer: boolean; brands: string[] };
export type Brand = { id: string; name: string };

export const LIST_LABELS: Record<AudienceList, string> = {
  digital: "Digital products",
  physical: "Physical products",
  other: "Not linked to a product yet",
};
export const STANDALONE_LABEL = "Standalone products";
// A campaign keeps to at most this many brands: the stored audience stays well under its 1 KB limit.
const MAX_BRANDS = 15;
const BRAND_ID = /^(standalone|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/**
 * Counts per combination, keyed "dpb|brand,brand" (1 or 0 for digital, physical and buyer, then the
 * sorted brands), and the brands there are to choose from.
 */
export type AudienceSummary = { total: number; combos: Record<string, number>; brands: Brand[] };

export const segmentKey = (s: Segment) => `${+s.digital}${+s.physical}${+s.buyer}|${[...s.brands].sort().join(",")}`;
const fromKey = (key: string): Segment => {
  const [flags, brands = ""] = key.split("|");
  return { digital: flags[0] === "1", physical: flags[1] === "1", buyer: flags[2] === "1", brands: brands ? brands.split(",") : [] };
};

/** Reads an audience from a request; anything that amounts to everyone comes back as null. */
export function parseAudience(raw: unknown): Audience | null {
  if (raw == null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new Error("Choose who gets this email.");
  const value = raw as Record<string, unknown>;
  const lists = Array.isArray(value.lists) ? value.lists : [];
  if (lists.some((list) => !(AUDIENCE_LISTS as readonly unknown[]).includes(list))) throw new Error("Choose who gets this email.");
  const picked = AUDIENCE_LISTS.filter((list) => lists.includes(list));
  if (!picked.length) throw new Error("Choose at least one list to send to.");
  const rawBrands = value.brands == null ? [] : value.brands;
  if (!Array.isArray(rawBrands) || rawBrands.length > MAX_BRANDS || rawBrands.some((id) => typeof id !== "string" || !BRAND_ID.test(id.toLowerCase())))
    throw new Error("Choose brands from your workspace.");
  const brands = [...new Set((rawBrands as string[]).map((id) => id.toLowerCase()))];
  const buyersOnly = value.buyersOnly === true;
  if (picked.length === AUDIENCE_LISTS.length && !buyersOnly && !brands.length) return null;
  return { lists: picked, buyersOnly, ...(brands.length ? { brands } : {}) };
}

export function inAudience(segment: Segment, audience: Audience | null) {
  if (!audience) return true;
  if (audience.buyersOnly && !segment.buyer) return false;
  if (audience.brands?.length && !segment.brands.some((brand) => audience.brands!.includes(brand))) return false;
  const linked = segment.digital || segment.physical;
  return (audience.lists.includes("digital") && segment.digital)
    || (audience.lists.includes("physical") && segment.physical)
    || (audience.lists.includes("other") && !linked);
}

/** How many people an audience reaches, counting anyone who matches twice once. */
export function audienceCount(summary: AudienceSummary, audience: Audience | null) {
  let total = 0;
  for (const [key, count] of Object.entries(summary.combos)) if (inAudience(fromKey(key), audience)) total += count;
  return total;
}

/** The size of one list, within the chosen brands. */
export function listCount(summary: AudienceSummary, list: AudienceList, brands: string[] = []) {
  return audienceCount(summary, { lists: [list], buyersOnly: false, ...(brands.length ? { brands } : {}) });
}

/** How many people one brand has, on any list. */
export function brandCount(summary: AudienceSummary, brand: string) {
  return audienceCount(summary, { lists: [...AUDIENCE_LISTS], buyersOnly: false, brands: [brand] });
}

/** People on both product lists, within the chosen brands. */
export function overlapCount(summary: AudienceSummary, brands: string[] = []) {
  let total = 0;
  for (const [key, count] of Object.entries(summary.combos)) {
    const segment = fromKey(key);
    if (segment.digital && segment.physical && (!brands.length || segment.brands.some((b) => brands.includes(b)))) total += count;
  }
  return total;
}

export const brandName = (brands: Brand[], id: string) =>
  id === STANDALONE ? STANDALONE_LABEL : brands.find((brand) => brand.id === id)?.name ?? "A removed storefront";

/** A short description of an audience, for the campaign list and the send dialog. */
export function describeAudience(audience: Audience | null, brands: Brand[] = []) {
  if (!audience) return "Everyone";
  const names = audience.lists.map((list) => (list === "other" ? "not linked yet" : list));
  let text = names.length === 3 ? "All lists" : names.join(" + ").replace(/^./, (c) => c.toUpperCase());
  if (audience.brands?.length) text = `${audience.brands.map((id) => brandName(brands, id)).join(", ")}: ${text.toLowerCase()}`;
  return audience.buyersOnly ? `${text}, buyers only` : text;
}
