// What Google Shopping (and Pinterest's catalogue, which reads the same file) needs to know about a product
// beyond its page: the Google category, who it's for, and a colour and size in the words Google accepts. Saved
// inside the product's page document as `page.google`, set in the product editor's Search tab or for many
// products at once in the Google Merchant Center app, and sent on every option by lib/google-feed.ts.
//
// Nothing here is ever guessed. The checks say what's missing; the merchant decides what is true.
// Safe for the browser: the category list itself is on the server (lib/google-taxonomy.ts).

export const GENDERS = ["female", "male", "unisex"] as const;
export const AGE_GROUPS = ["newborn", "infant", "toddler", "kids", "adult"] as const;
export type Gender = (typeof GENDERS)[number];
export type AgeGroup = (typeof AGE_GROUPS)[number];
export const GENDER_LABELS: Record<Gender, string> = { female: "Women", male: "Men", unisex: "Unisex" };
export const AGE_LABELS: Record<AgeGroup, string> = {
  newborn: "Newborn (up to 3 months)", infant: "Infant (3 to 12 months)", toddler: "Toddler (1 to 5 years)",
  kids: "Kids (5 to 13 years)", adult: "Adult (teens and up)",
};

export type GoogleListing = {
  /** Google product category ID, e.g. 212 for Shirts & Tops. */
  category?: number;
  gender?: Gender;
  ageGroup?: AgeGroup;
  /** The option that holds the colour or size, when it isn't the one named Colour or Size. */
  colorOption?: string;
  sizeOption?: string;
  /** Used only when no option holds the colour or size. */
  color?: string;
  size?: string;
  /** Google's size label for a size shoppers see, e.g. "M Recommended 85 105kg" → "M". */
  sizes?: Record<string, string>;
};

export class GoogleListingError extends Error {}

const MAX_LABELS = 200;
const words = (value: unknown, max: number, label: string) => {
  if (value == null || value === "") return "";
  if (typeof value !== "string" || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) throw new GoogleListingError(`${label} must be plain text.`);
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length > max) throw new GoogleListingError(`${label} must be ${max} characters or fewer.`);
  return text;
};

/** Why Google would refuse a colour, or null. Up to three colours, split by "/". */
export function colorProblem(color: string): string | null {
  if (color.includes(",")) return "Google doesn't accept commas in a colour. For more than one, use a slash, like Black/White.";
  const parts = color.split("/").map((part) => part.trim());
  if (color.length > 100 || parts.some((part) => part.length > 40)) return "Keep each colour to 40 characters or fewer.";
  if (parts.length > 3 || parts.some((part) => !part)) return "Google takes up to three colours, split by a slash, like Black/White.";
  if (!/\p{L}/u.test(color)) return "Google needs a colour name, not a number.";
  if (/^(?:n\/?a|none|various|multi-?colou?r(?:ed)?|assorted|see (?:photo|image|picture)s?)$/i.test(color)) return `Google doesn't accept “${color}”. Name the main colour.`;
  return null;
}
/** Why Google would refuse a size, or null. */
export function sizeProblem(size: string): string | null {
  if (size.includes(",")) return "Google doesn't accept commas in a size.";
  if (size.length > 100) return "Keep the size to 100 characters or fewer.";
  if (/^(?:n\/?a|none|multi-?size|various|assorted)$/i.test(size)) return `Google doesn't accept “${size}” as a size.`;
  return null;
}

/** Validates stored or submitted fields. Undefined when nothing is set, so documents stay small. */
export function parseGoogleListing(value: unknown): GoogleListing | undefined {
  if (value == null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) throw new GoogleListingError("Google details must be an object.");
  const raw = value as Record<string, unknown>;
  const listing: GoogleListing = {};
  if (raw.category != null) {
    if (typeof raw.category !== "number" || !Number.isInteger(raw.category) || raw.category < 1 || raw.category > 9_999_999) throw new GoogleListingError("Choose a Google category from the list.");
    listing.category = raw.category;
  }
  if (raw.gender != null && raw.gender !== "") {
    if (!(GENDERS as readonly unknown[]).includes(raw.gender)) throw new GoogleListingError("Choose women, men or unisex.");
    listing.gender = raw.gender as Gender;
  }
  if (raw.ageGroup != null && raw.ageGroup !== "") {
    if (!(AGE_GROUPS as readonly unknown[]).includes(raw.ageGroup)) throw new GoogleListingError("Choose an age group from the list.");
    listing.ageGroup = raw.ageGroup as AgeGroup;
  }
  const colorOption = words(raw.colorOption, 30, "The colour option"), sizeOption = words(raw.sizeOption, 30, "The size option");
  if (colorOption) listing.colorOption = colorOption;
  if (sizeOption) listing.sizeOption = sizeOption;
  const color = words(raw.color, 100, "The colour"), size = words(raw.size, 100, "The size");
  const refused = (color && colorProblem(color)) || (size && sizeProblem(size));
  if (refused) throw new GoogleListingError(refused);
  if (color) listing.color = color;
  if (size) listing.size = size;
  if (raw.sizes != null) {
    if (typeof raw.sizes !== "object" || Array.isArray(raw.sizes)) throw new GoogleListingError("Size labels must be an object.");
    const entries = Object.entries(raw.sizes as Record<string, unknown>);
    if (entries.length > MAX_LABELS) throw new GoogleListingError(`A product can have at most ${MAX_LABELS} size labels.`);
    const sizes: [string, string][] = [];
    for (const [shown, label] of entries) {
      const clean = words(label, 100, "A size label");
      const problem = clean && sizeProblem(clean);
      if (problem) throw new GoogleListingError(problem);
      if (clean && shown.length <= 120) sizes.push([shown, clean]);
    }
    if (sizes.length) listing.sizes = Object.fromEntries(sizes);
  }
  return Object.keys(listing).length ? listing : undefined;
}

/** A product page's Google fields; empty when there are none or they don't read. */
export function googleListingOf(page: unknown): GoogleListing {
  try {
    return parseGoogleListing((page as { google?: unknown } | null)?.google) ?? {};
  } catch {
    return {};
  }
}

const COLOR_NAMES = ["color", "colour"], SIZE_NAMES = ["size"];
const named = (options: Record<string, string>, names: string[]) => Object.keys(options).find((name) => names.includes(name.trim().toLowerCase()));
/** The option holding the colour and the one holding the size: the merchant's choice, or the ones named so. */
export function googleOptions(listing: GoogleListing, options: Record<string, string>) {
  const pick = (chosen: string | undefined, names: string[]) => (chosen && Object.hasOwn(options, chosen) ? chosen : named(options, names));
  return { color: pick(listing.colorOption, COLOR_NAMES), size: pick(listing.sizeOption, SIZE_NAMES) };
}
/** The colour and size one option sends to Google. */
export function googleVariant(listing: GoogleListing, options: Record<string, string>) {
  const from = googleOptions(listing, options);
  const value = (name: string) => (options[name] ?? "").replace(/\s+/g, " ").trim();
  const shown = from.size ? value(from.size) : "";
  const labels = listing.sizes ?? {};
  return {
    color: (from.color ? value(from.color) : listing.color) || null,
    size: (from.size ? (Object.hasOwn(labels, options[from.size]) ? labels[options[from.size]] : shown) : listing.size) || null,
  };
}

// ---------- What each category needs (US) ----------
// support.google.com/merchants: gender 6324479, age_group 6324463, color 6324487, size 6324492. In the US, every
// product under Apparel & Accessories (166) needs a colour, a gender and an age group, apart from the accessories
// Google lists as exempt; Clothing (1604) and Shoes (187) need a size too. Other categories need none of them.
const SIZED = new Set([
  1604, 5322, 3951, 5697, 3128, 3455, 3188, 6087, 3729, 5378, 499979, 5460, 5462, 5461, 5552, 5379, 5517, 6006, 7003, 5463, 5555,
  182, 5408, 5549, 5424, 5425, 5622, 5412, 5423, 5409, 5410, 5411, 5621, 2271, 5182, 5250, 5490, 7132, 203, 5506, 5598, 5514,
  3066, 5909, 1831, 7313, 204, 212, 207, 1581, 6229, 6228, 2331, 5344, 208, 5713, 5513, 2580, 2302, 1594, 5183, 1516, 1580, 211,
  5388, 6031, 5674, 6227, 5673, 5678, 5677, 5343, 5684, 5683, 5682, 5681, 5680, 5679, 5483, 8149, 8248, 7281, 5676, 213, 7207,
  7208, 7211, 7210, 7209, 214, 215, 5327, 1772, 2563, 2160, 1675, 1807, 2963, 1578, 209, 2745, 2562, 5834, 2306, 5484, 5878,
  7235, 7237, 2396, 7236, 5949, 206, 3414, 3598, 3888, 3191, 3439, 3683, 3724, 3958, 4003, 3253, 5564, 3379, 3852, 2292, 5441,
  5330, 5329, 187,
]);
const APPAREL = new Set([
  166, 167, 5942, 5422, 5623, 5624, 5625, 5626, 1786, 168, 543586, 543587, 3913, 169, 5443, 5446, 6985, 6984, 193, 5114, 6238,
  170, 171, 8451, 2477, 4057, 1948, 6183, 502988, 543646, 543645, 543644, 5915, 1662, 1483, 5914, 7305, 7307, 7306, 181, 7133,
  5207, 173, 2020, 7054, 1922, 5939, 5941, 6268, 502987, 7230, 176, 4179, 499972, 177, 543673, 543674, 178, 179, 180, 5390, 5688,
  5686, 5687, 5685, 1893, 184, 5192, 7304, 8017, 5907, 8200, 5426, 500118, 500008, 8018, 5387, 5193, 5194, 6552, 6460, 175, 6277,
  5841, 6551, 6170, 6169, 3032, 2668, 188, 189, 190, 191, 197, 192, 194, 6463, 196, 200, 5122, 5123, 7471, 6870, 201, 1933, 5567,
  7078, 5385, 1856, 2427,
]);
/** Pinback buttons, keychains, watch bands and other accessories where who it's for is optional. */
const NO_AUDIENCE = new Set([4179, 180, 1893, 5385, 1856, 2427, 5123, 175, 5841, 6277, 6460, 6170, 6870, 7471, 5207, 5114]);
const CUFFLINKS = 193;

export type GoogleNeeds = { gender: boolean; ageGroup: boolean; color: boolean; size: boolean };
export function googleNeeds(category: number | undefined): GoogleNeeds {
  const sized = category !== undefined && SIZED.has(category), apparel = sized || (category !== undefined && APPAREL.has(category));
  const audience = apparel && !NO_AUDIENCE.has(category!);
  return { gender: audience, ageGroup: audience && category !== CUFFLINKS, color: apparel, size: sized };
}

// ---------- The check ----------

export type GoogleField = "category" | "gender" | "ageGroup" | "color" | "size" | "photo" | "shipping" | "currency";
export type GoogleProblem = { field: GoogleField; text: string };

/** A value that is only a clothing size, or starts with one: "M", "2XL Recommended 130 145kg". */
export const SIZE_LIKE = /^(?:x{0,5}s|m|x{0,5}l|\d{1,2}xl)(?:$|\s)/i;
/** A size with advice mixed in: "M Recommended 85 105kg". */
export const wordySize = (size: string) => size.length > 20 || /recommend|suggest|\d\s?(?:kg|lbs?|cm)\b/i.test(size);
/** "M" for "M Recommended 85 105kg"; null when the size is already short or doesn't start with one. */
export const sizeOfWordy = (size: string) => (wordySize(size) && SIZE_LIKE.test(size) ? size.trim().split(/\s/)[0].toUpperCase() : null);
const some = (values: string[]) => {
  const list = [...new Set(values)];
  return list.slice(0, 2).map((value) => `“${value}”`).join(" and ") + (list.length > 2 ? ` and ${list.length - 2} more` : "");
};

/** What Google is missing for a product, in plain words. `variants` are the options for sale. */
export function googleProblems(listing: GoogleListing, variants: readonly { options: Record<string, string> }[]): GoogleProblem[] {
  const problems: GoogleProblem[] = [];
  if (!listing.category) return [{ field: "category", text: "Choose a Google category. It decides what else Google needs." }];
  const needs = googleNeeds(listing.category);
  if (needs.gender && !listing.gender) problems.push({ field: "gender", text: "Say who it's for: women, men or unisex." });
  if (needs.ageGroup && !listing.ageGroup) problems.push({ field: "ageGroup", text: "Choose an age group." });
  const values = variants.map((variant) => googleVariant(listing, variant.options));
  const total = values.length, count = (n: number) => (n === total ? "" : ` on ${n} of ${total} options`);
  const colors = values.flatMap((value) => value.color ?? []), sizes = values.flatMap((value) => value.size ?? []);
  if (needs.color && colors.length < total) problems.push({ field: "color", text: `Add a colour${count(total - colors.length)}.` });
  const swapped = colors.filter((color) => SIZE_LIKE.test(color));
  if (swapped.length) problems.push({ field: "color", text: `The colour reads like a size: ${some(swapped)}. Choose which option holds the colour and which holds the size.` });
  const badColor = colors.find((color) => colorProblem(color));
  if (badColor && !swapped.length) problems.push({ field: "color", text: `“${badColor}”: ${colorProblem(badColor)}` });
  if (needs.size && sizes.length < total) problems.push({ field: "size", text: `Add a size${count(total - sizes.length)}. For one size fits all, write “One size”.` });
  if (needs.size) {
    const wordy = sizes.filter(wordySize);
    if (wordy.length) problems.push({ field: "size", text: `Shorten the size for Google: ${some(wordy)}. Shoppers keep seeing the full text.` });
  }
  const badSize = sizes.find((size) => sizeProblem(size));
  if (badSize) problems.push({ field: "size", text: sizeProblem(badSize)! });
  return problems;
}
