// Who an email campaign goes to. Every subscriber who agreed to marketing emails falls on one or both
// product lists, worked out from how they signed up and what they bought or put in a bag:
//   digital  - a free download, a digital-product storefront, or a digital order or bag
//   physical - a storefront of shipped products, or a physical order or bag
// Someone with ties to both is on both, and still gets a campaign once. Anyone with no tie yet (added
// by hand, or from a sign-up form with no products behind it) is "other". Pure, so the campaign editor
// counts exactly what sending will reach.

export const AUDIENCE_LISTS = ["digital", "physical", "other"] as const;
export type AudienceList = (typeof AUDIENCE_LISTS)[number];
/** A campaign's audience. null on a campaign means everyone, as campaigns did before lists existed. */
export type Audience = { lists: AudienceList[]; buyersOnly: boolean };
export type Segment = { digital: boolean; physical: boolean; buyer: boolean };

export const LIST_LABELS: Record<AudienceList, string> = {
  digital: "Digital products",
  physical: "Physical products",
  other: "Not linked to a product yet",
};

/** Counts per combination of lists, keyed "dpb" with 1 or 0 for digital, physical and buyer. */
export type AudienceSummary = { total: number; combos: Record<string, number> };

export const segmentKey = (s: Segment) => `${+s.digital}${+s.physical}${+s.buyer}`;

/** Reads an audience from a request; anything that amounts to everyone comes back as null. */
export function parseAudience(raw: unknown): Audience | null {
  if (raw == null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new Error("Choose who gets this email.");
  const value = raw as Record<string, unknown>;
  const lists = Array.isArray(value.lists) ? value.lists : [];
  if (lists.some((list) => !(AUDIENCE_LISTS as readonly unknown[]).includes(list))) throw new Error("Choose who gets this email.");
  const picked = AUDIENCE_LISTS.filter((list) => lists.includes(list));
  if (!picked.length) throw new Error("Choose at least one list to send to.");
  const buyersOnly = value.buyersOnly === true;
  return picked.length === AUDIENCE_LISTS.length && !buyersOnly ? null : { lists: picked, buyersOnly };
}

export function inAudience(segment: Segment, audience: Audience | null) {
  if (!audience) return true;
  if (audience.buyersOnly && !segment.buyer) return false;
  const linked = segment.digital || segment.physical;
  return (audience.lists.includes("digital") && segment.digital)
    || (audience.lists.includes("physical") && segment.physical)
    || (audience.lists.includes("other") && !linked);
}

/** How many people an audience reaches, counting anyone on two lists once. */
export function audienceCount(summary: AudienceSummary, audience: Audience | null) {
  let total = 0;
  for (const [key, count] of Object.entries(summary.combos)) {
    const segment = { digital: key[0] === "1", physical: key[1] === "1", buyer: key[2] === "1" };
    if (inAudience(segment, audience)) total += count;
  }
  return total;
}

/** The size of one list, for its label. */
export function listCount(summary: AudienceSummary, list: AudienceList) {
  return audienceCount(summary, { lists: [list], buyersOnly: false });
}

/** People on both product lists. */
export function overlapCount(summary: AudienceSummary) {
  return (summary.combos["110"] ?? 0) + (summary.combos["111"] ?? 0);
}

/** A short description of an audience, for the campaign list and the send dialog. */
export function describeAudience(audience: Audience | null) {
  if (!audience) return "Everyone";
  const names = audience.lists.map((list) => (list === "other" ? "not linked yet" : list));
  const lists = names.length === 3 ? "All lists" : names.join(" + ").replace(/^./, (c) => c.toUpperCase());
  return audience.buyersOnly ? `${lists}, buyers only` : lists;
}
