import {
  AGE_LABELS, colorProblem, GENDER_LABELS, googleListingOf, googleNeeds, googleOptions, googleProblems, parseGoogleListing, sizeOfWordy, SIZE_LIKE,
  type GoogleListing,
} from "./google-product";

// Fills in Google details from what is already written about a product: its name, its tagline, its supplier's
// name for it and its options. Only plain statements count ("Women's", "Unisex", sizes S to XL); when nothing
// says it, the field stays empty for the merchant. Every value comes with the words it was read from, and
// nothing is saved until the merchant agrees. Safe for the browser: category names are repeated here so the
// full list stays on the server (tests/google-suggest.test.ts checks them against it).

const CLOTHING = "Apparel & Accessories > Clothing", ACCESSORY = "Apparel & Accessories > Clothing Accessories", JEWELRY = "Apparel & Accessories > Jewelry", DRINKWARE = "Home & Garden > Kitchen & Dining > Tableware > Drinkware";
/** What a product name ends with, and Google's category for it. The first match wins, so the specific come first. */
const KINDS: [RegExp, number, string][] = [
  [/(?:baby|infant|newborn) (?:one[ -]?piece|bodysuit|onesie)s?|onesies?/, 5411, `${CLOTHING} > Baby & Toddler Clothing > Baby One-Pieces`],
  [/(?:dog|puppy) (?:hoodie|sweater|shirt|t-?shirt|coat|jacket|bandana)s?/, 5004, "Animals & Pet Supplies > Pet Supplies > Dog Supplies > Dog Apparel"],
  [/(?:hair )?claw(?: clip)?s?|hair clips?/, 543645, `${ACCESSORY} > Hair Accessories > Hair Pins, Claws & Clips > Hair Claws & Clips`],
  [/headbands?/, 1662, `${ACCESSORY} > Hair Accessories > Headbands`],
  [/(?:night ?gown|pajama|pyjama)s?(?: set)?/, 208, `${CLOTHING} > Sleepwear & Loungewear`],
  [/jumpsuits?|rompers?|playsuits?/, 5250, `${CLOTHING} > One-Pieces > Jumpsuits & Rompers`],
  [/(?:swim ?suit|bikini|swimwear|swim trunk)s?(?: set)?/, 211, `${CLOTHING} > Swimwear`],
  [/dress(?:es)?/, 2271, `${CLOTHING} > Dresses`],
  [/skirts?/, 1581, `${CLOTHING} > Skirts`],
  [/shorts/, 207, `${CLOTHING} > Shorts`],
  [/jeans|trousers|pants|leggings|joggers|sweatpants|chinos/, 204, `${CLOTHING} > Pants`],
  [/jackets?|coats?|parkas?|blazers?/, 5598, `${CLOTHING} > Outerwear > Coats & Jackets`],
  [/t-?shirts?|tees?|shirts?|blouses?|hoodies?|hooded sweatshirts?|sweatshirts?|sweaters?|cardigans?|tank tops?|crop tops?|polos?|pullovers?/, 212, `${CLOTHING} > Shirts & Tops`],
  [/socks/, 209, `${CLOTHING} > Underwear & Socks > Socks`],
  [/sneakers|boots|sandals|slippers|loafers|heels|shoes/, 187, "Apparel & Accessories > Shoes"],
  [/beanies?|hats?|(?:baseball|snapback|trucker) caps?/, 173, `${ACCESSORY} > Hats`],
  [/scarf|scarves/, 177, `${ACCESSORY} > Scarves & Shawls`],
  [/sunglasses/, 178, `${ACCESSORY} > Sunglasses`],
  [/necklaces?/, 196, `${JEWELRY} > Necklaces`],
  [/earrings?/, 194, `${JEWELRY} > Earrings`],
  [/bracelets?/, 191, `${JEWELRY} > Bracelets`],
  [/(?:eco|canvas|cotton|organic|grocery|shopping) tote(?: bag)?s?/, 5608, "Luggage & Bags > Shopping Totes"],
  [/(?:crossbody|cross-body|shoulder|hobo|flap)(?: bag)?s?|hand ?bags?|purses?|clutch(?:es)?/, 3032, "Apparel & Accessories > Handbags, Wallets & Cases > Handbags"],
  [/backpacks?/, 100, "Luggage & Bags > Backpacks"],
  [/(?:phone|iphone|samsung) cases?/, 2353, "Electronics > Communications > Telephony > Mobile Phone Accessories > Mobile Phone Cases"],
  [/mugs?/, 2169, `${DRINKWARE} > Mugs`],
  [/tumblers?/, 2951, `${DRINKWARE} > Tumblers`],
  [/water bottles?/, 3809, "Home & Garden > Kitchen & Dining > Food & Beverage Carriers > Water Bottles"],
  [/posters?|(?:art|matte|wall|canvas|framed) prints?|wall art/, 500044, "Home & Garden > Decor > Artwork > Posters, Prints, & Visual Artwork"],
  [/throw pillows?/, 4454, "Home & Garden > Decor > Throw Pillows"],
  [/blankets?/, 1985, "Home & Garden > Linens & Bedding > Bedding > Blankets"],
  [/candles?/, 588, "Home & Garden > Decor > Home Fragrances > Candles"],
  [/notebooks?|journals?/, 961, "Office Supplies > General Office Supplies > Paper Products > Notebooks & Notepads"],
  [/stickers?/, 4054, "Arts & Entertainment > Hobbies & Creative Arts > Arts & Crafts > Art & Crafting Materials > Embellishments & Trims > Decorative Stickers"],
  [/mouse ?pads?/, 1993, "Electronics > Electronics Accessories > Computer Accessories > Mouse Pads"],
  [/jigsaw puzzles?/, 2618, "Toys & Games > Puzzles > Jigsaw Puzzles"],
  [/greeting cards?/, 95, "Arts & Entertainment > Party & Celebration > Gift Giving > Greeting & Note Cards"],
];
export const SUGGESTED_CATEGORIES = KINDS.map(([, id, path]) => ({ id, path }));

const COLOURS = ["black", "white", "grey", "gray", "silver", "gold", "beige", "cream", "ivory", "brown", "tan", "khaki", "red", "burgundy", "pink", "peach", "coral", "yellow", "green", "olive", "teal", "turquoise", "blue", "navy", "purple", "lavender", "lilac"];
const CHILD = /\b(?:kids?|youths?|bab(?:y|ies)|toddlers?|infants?|newborns?|child(?:ren)?|girls?|boys?|juniors?|teens?)\b/i;
const WOMEN = /\b(?:wom[ae]n(?:['’]?s)?|ladies|female)\b/i, MEN = /\b(?:m[ae]n(?:['’]?s)?|gents|male)\b/i, UNISEX = /\bunisex\b/i;

export type SuggestSource = {
  name: string; tagline?: string | null;
  /** The supplier's own names for it: Printful's catalogue name, or the words in a CJ link. */
  supplier?: readonly string[];
  /** The options for sale. */
  variants: readonly { options: Record<string, string> }[];
};
export type GoogleSuggestion = {
  /** Only the fields that were empty. */
  listing: GoogleListing;
  category: { id: number; path: string } | null;
  /** Each value in plain words and where it came from. */
  lines: { what: string; why: string }[];
  /** True when nothing about the listing itself is missing afterwards. */
  complete: boolean;
};

/** The words in a CJ product link: ".../product/linen-shirt-for-women-p-2411280545551622700.html". */
export function supplierWords(url: string | null | undefined): string | null {
  const slug = /^https:\/\/(?:[a-z0-9-]+\.)*cjdropshipping\.com\/product\/([a-z0-9-]+?)-p-[\w-]+\.html/i.exec(url?.trim() ?? "")?.[1];
  return slug ? slug.replace(/-+/g, " ").replace(/\b(wom[ae]n|m[ae]n) s\b/gi, "$1's").trim() : null;
}

/** The kind of thing a name ends with; "Dress Hanger" isn't a dress, so only the end counts. */
function kindOf(name: string) {
  for (const part of name.toLowerCase().split(/\s*[|:–—(),]\s*|\s+-\s+|\s+(?:with|for|in)\s+/)) {
    const text = part.replace(/\s+\d+(?:\.\d+)?\s?(?:oz|ml|cm|in|inch)?$/, "").trim();
    for (const [words, id, path] of KINDS) {
      const found = new RegExp(`(?:^|\\s)(${words.source})$`).exec(text);
      if (found) return { id, path, word: found[1] };
    }
  }
  return null;
}

/** Google details that can be read from the product as it stands, for the fields still empty. Null when there are none. */
export function suggestGoogle(source: SuggestSource, current: GoogleListing = {}): GoogleSuggestion | null {
  const listing: GoogleListing = {}, lines: GoogleSuggestion["lines"] = [], names = (source.supplier ?? []).filter(Boolean);
  const said: [string, string][] = [["the name", source.name], ["the tagline", source.tagline ?? ""], ...names.map((name): [string, string] => ["your supplier", name])];
  let category: GoogleSuggestion["category"] = null;

  if (!current.category) {
    const own = kindOf(source.name), theirs = own ? null : names.map(kindOf).find((kind) => kind) ?? null, kind = own ?? theirs;
    if (kind) {
      category = { id: kind.id, path: kind.path };
      listing.category = kind.id;
      lines.push({ what: kind.path.split(" > ").at(-1)!, why: `${own ? "the name" : "your supplier"} says “${kind.word}”` });
    }
  }
  const needs = googleNeeds(current.category ?? listing.category);
  const optionNames = [...new Set(source.variants.flatMap((variant) => Object.keys(variant.options)))];
  const valuesOf = (option: string) => [...new Set(source.variants.map((variant) => (variant.options[option] ?? "").trim()))];
  const allSizes = (option: string) => { const values = valuesOf(option); return values.length > 0 && values.every((value) => SIZE_LIKE.test(value)); };

  // Suppliers sometimes put sizes under "Color" and colours under "Size".
  if (needs.color || needs.size) {
    const now = googleOptions(current, source.variants[0]?.options ?? {}), sized = optionNames.filter(allSizes);
    if (sized.length === 1 && optionNames.length <= 2) {
      const [size] = sized, other = optionNames.find((name) => name !== size);
      if (needs.size && !current.sizeOption && now.size !== size) {
        listing.sizeOption = size;
        lines.push({ what: `Size from “${size}”`, why: `it holds ${valuesOf(size)[0].split(/\s/)[0]} and other sizes` });
      }
      if (other && !current.colorOption && now.color === size && valuesOf(other).every((value) => value && !SIZE_LIKE.test(value) && !colorProblem(value))) {
        listing.colorOption = other;
        lines.push({ what: `Colour from “${other}”`, why: `it holds ${valuesOf(other)[0]}` });
      }
    }
  }
  const options = googleOptions({ ...listing, ...current }, source.variants[0]?.options ?? {});
  if (needs.size && options.size && !current.sizes) {
    const wordy = valuesOf(options.size).flatMap((value) => { const short = sizeOfWordy(value); return short ? [[value, short] as const] : []; });
    if (wordy.length && new Set(wordy.map(([, short]) => short)).size === wordy.length) {
      listing.sizes = Object.fromEntries(wordy);
      lines.push({ what: `Sizes ${wordy.map(([, short]) => short).join(", ")}`, why: "the short part of each size" });
    }
  }

  if (needs.gender && !current.gender) {
    // Children's things often say "women" too ("mommy and me"), so those are left to the merchant.
    for (const [where, text] of said) {
      const unisex = UNISEX.exec(text), women = WOMEN.exec(text), men = MEN.exec(text);
      if (CHILD.test(text)) break;
      if (!unisex && !women && !men) continue;
      listing.gender = unisex || (women && men) ? "unisex" : women ? "female" : "male";
      lines.push({ what: GENDER_LABELS[listing.gender], why: `${where} says “${(unisex ?? (women && men ? null : women ?? men))?.[0] ?? "women and men"}”` });
      break;
    }
  }
  if (needs.ageGroup && !current.ageGroup && !said.some(([, text]) => CHILD.test(text))) {
    const adultSizes = optionNames.some(allSizes), grown = said.find(([, text]) => WOMEN.test(text) || MEN.test(text));
    if (adultSizes || grown) {
      listing.ageGroup = "adult";
      lines.push({ what: AGE_LABELS.adult.split(" (")[0], why: adultSizes ? "it comes in adult sizes" : `${grown![0]} says so` });
    }
  }
  if (needs.color && !options.color && !current.color) {
    const found = COLOURS.filter((colour) => new RegExp(`\\b${colour}\\b`, "i").test(source.name));
    if (found.length === 1 && source.variants.length === 1) {
      listing.color = found[0][0].toUpperCase() + found[0].slice(1);
      lines.push({ what: listing.color, why: `the name says “${listing.color}”` });
    }
  }
  if (!Object.keys(listing).length) return null;
  return { listing, category, lines, complete: source.variants.length > 0 && !googleProblems({ ...listing, ...current }, source.variants).length };
}

/** The suggestion for a stored page, checked like anything a merchant types. */
export function suggestedListing(source: SuggestSource, page: unknown): GoogleListing | undefined {
  const current = googleListingOf(page), found = suggestGoogle(source, current);
  return found ? parseGoogleListing({ ...found.listing, ...current }) : undefined;
}
