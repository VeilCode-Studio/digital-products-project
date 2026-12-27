import type { Section } from "./store-page";
import type { AbroadCountry, DeliveryOptions, ShipCountry } from "./shipping-countries";

// Merchants write their own shipping words on a page ("US shipping $8.06", "Arrives in 7–13 days"), and those
// describe delivery in the United States. When a shopper picks another country, whatever only holds for the US
// is left out, and the live price and dates for their country speak instead. Where the supplier prices US
// delivery live too, typed US prices and delivery days are left out as well: they go stale, and would disagree
// with the quote beside them and in the bag. Safe to import from the browser.

const SHIPPING = /\b(?:ship(?:s|ped|ping|ment|ments)?|deliver\w*|transit|postage|dispatch\w*|arriv\w*)\b/i;
const NAMES_US = /\bU\.S\.|(?<!\b(?:CONTACT|EMAIL|CALL|MESSAGE|ASK|WITH) )\bUSA?\b/;
const NAMES_US_ANY_CASE = /\bunited states\b|\bdomestic\b/i;
const NAMES: Record<AbroadCountry, RegExp> = {
  CA: /\bcanad(?:a|ian)\b/i,
  GB: /\bU\.?K\b|\bunited kingdom\b|\bbrit(?:ain|ish)\b/i,
  AU: /\baustralian?\b/i,
};
const EVERYWHERE = /\b(?:worldwide|international(?:ly)?|globally|anywhere)\b/i;
const NEGATIVE = /\b(?:no|not|cannot|only)\b|n['’]t\b/i;
const DAYS = /\d[\s-]*(?:(?:–|—|to)\s*\d+[\s-]*)?(?:(?:business|working|calendar)\s+)?(?:day|week|hour)s?\b/i;
/** "Ships in 24 hours" is about preparing the order, which is the same for every country. */
const PREPARING = /\b(?:dispatch(?:ed|es)?|ships?|shipped)\b[^.]{0,20}\b(?:in|within)\b/i;
const TRAVELLING = /\b(?:transit|deliver\w*|arriv\w*|shipping)\b/i;
const RETURNS = /\b(?:returns?|refunds?|exchanges?|warranty|guarantee)\b/i;
const PRICE = /[$£€]\s?\d/;
const FREE = /\bfree\b/i;
const FREE_SHIPPING = /\bfree\s+(?:\w+\s+)?(?:ship|deliver|post)/i;

/** A figure for delivery itself, not "within 30 days of delivery". */
const AFTER_ARRIVAL = /\b(?:of|after|from)\s+(?:\w+\s+)?(?:deliver\w*|arriv\w*|receiv\w*|receipt)\b/i;
const CARRIAGE = /\b(?:ship(?:s|ped|ping)?|deliver\w*|postage)\b/i;
const MAKING = /\b(?:process\w*|pack\w*|prepar\w*|print\w*|made|make|dispatch\w*)\b/i;
const SENDING_BACK = /\b(?:return|refund|exchang|warrant|guarante|cancel|replac)\w*/i;
const OVER = /\b(?:over|above|from|when|spend)\b/i;
const QUOTED = /\b(?:supplier quote|quote checked|processing time)\b/i;

export type Destination = {
  country: ShipCountry; /** The store pays for delivery there. */ free: boolean;
  /** A live US quote is shown, so typed US prices and delivery days step aside. */ live?: boolean;
};
export const LIVE_US: Destination = { country: "US", free: false, live: true };
const asWritten = (to: Destination) => to.country === "US" && !to.live;

/** Whether text states a US delivery price or time the live quote now gives. `about`: it sits under a shipping title. */
function outdated(text: string, about = false) {
  if (!about && !SHIPPING.test(text)) return false;
  if (SENDING_BACK.test(text)) return false;
  // Another country's figures are not the US quote's to replace.
  if (Object.values(NAMES).some((name) => name.test(text)) && !NAMES_US.test(text) && !NAMES_US_ANY_CASE.test(text)) return false;
  if (FREE_SHIPPING.test(text) || (FREE.test(text) && CARRIAGE.test(text))) return !(OVER.test(text) && PRICE.test(text));
  if (PRICE.test(text) && (about || CARRIAGE.test(text))) return true;
  if (!DAYS.test(text) || AFTER_ARRIVAL.test(text)) return false;
  return TRAVELLING.test(text) || (about && !MAKING.test(text) && !PREPARING.test(text));
}

/** Text under its own title or question, which can say what "7–13 business days" is about. */
function copyUnder(title: string, text: string, to: Destination) {
  if (!to.live || !SHIPPING.test(title) || SENDING_BACK.test(title)) return copyFor(text, to);
  const kept = pieces(text, (piece) => !outdated(piece, true));
  // Notes on how the typed figures were worked out mean nothing once those are gone.
  return kept === text ? text : pieces(kept, (piece) => !QUOTED.test(piece));
}

function pieces(text: string, keep: (piece: string) => boolean) {
  return text.split(/(\n\s*\n)/).map((paragraph) => {
    if (!paragraph.trim()) return paragraph;
    // Sentences, and the "A · B" pieces of an announcement bar.
    const all = paragraph.split(/(?<=[.!?])(?<!\bU\.S\.)\s+|\s+(?=[·|•]\s)/), kept = all.filter(keep);
    return kept.length === all.length ? paragraph : kept.join(" ").replace(/^\s*[·|•]\s*/, "");
  }).join("").trim();
}

export function destinationIn(options: DeliveryOptions, country: ShipCountry): Destination {
  return { country, free: !!options.abroad?.find((entry) => entry.code === country)?.free };
}

/** Whether a short piece of text is still true for an order going to this country. */
export function fitsDestination(text: string, { country, free, live }: Destination) {
  if (country === "US" && live) return !outdated(text);
  if (country === "US" || !SHIPPING.test(text)) return true;
  if (NAMES[country].test(text)) return true;
  const us = NAMES_US.test(text) || NAMES_US_ANY_CASE.test(text);
  if (EVERYWHERE.test(text)) return !NEGATIVE.test(text);
  if (us) return false;
  if (/\breturn shipping\b/i.test(text)) return true;
  if (PRICE.test(text)) return false;
  if (FREE_SHIPPING.test(text) || (FREE.test(text) && !RETURNS.test(text))) return free;
  if (DAYS.test(text) && !RETURNS.test(text)) return PREPARING.test(text) && !TRAVELLING.test(text);
  return true;
}

/** The text without the sentences that don't hold for this shopper. */
export function copyFor(text: string, to: Destination) {
  if (asWritten(to) || !SHIPPING.test(text)) return text;
  return pieces(text, (piece) => fitsDestination(piece, to));
}

/** A titled item: gone when its title is US-only, or when its words about shipping were all it said. */
function itemFor<T extends { title: string; text: string }>(item: T, to: Destination): T[] {
  if (!fitsDestination(item.title, to)) return [];
  const text = copyUnder(item.title, item.text, to);
  return item.text && !text && SHIPPING.test(item.title) ? [] : [{ ...item, text }];
}

/** A page section as a shopper in this country should read it, or null when nothing in it holds for them. */
export function sectionFor(section: Section, to: Destination): Section | null {
  if (asWritten(to)) return section;
  switch (section.type) {
    case "guarantee": {
      // The store's US rates are listed here too, so a shipping title without words has nothing left to say.
      if (!fitsDestination(section.data.title, to)) return null;
      const text = copyUnder(section.data.title, section.data.text, to);
      return !text && (section.data.text || SHIPPING.test(section.data.title)) ? null : { ...section, data: { ...section.data, text } };
    }
    case "faq": {
      const items = section.data.items.flatMap((item) => {
        // Read together, since "To the United States" only means delivery next to its question.
        if (!fitsDestination(item.question, to) || (!to.live && SHIPPING.test(item.question) && !fitsDestination(`${item.question} ${item.answer}`, to))) return [];
        const answer = copyUnder(item.question, item.answer, to);
        return answer ? [{ ...item, answer }] : [];
      });
      return items.length || !section.data.items.length ? { ...section, data: { ...section.data, items } } : null;
    }
    case "specs":
      return { ...section, data: { ...section.data, rows: section.data.rows.filter((row) => fitsDestination(`${row.label}: ${row.value}`, to)) } };
    case "benefits":
      return { ...section, data: { ...section.data, items: section.data.items.flatMap((item) => itemFor(item, to)) } };
    case "features":
      return { ...section, data: { ...section.data, items: section.data.items.flatMap((item) => itemFor(item, to)) } };
    case "how_it_works":
      return { ...section, data: { ...section.data, steps: section.data.steps.flatMap((step) => itemFor(step, to)) } };
    case "bento":
      return { ...section, data: { ...section.data, tiles: section.data.tiles.flatMap((tile) => itemFor(tile, to)) } };
    case "showcase":
    case "image_banner":
    case "final_cta":
      return fitsDestination(section.data.headline, to)
        ? { ...section, data: { ...section.data, text: copyFor(section.data.text, to) } } as Section
        : null;
    case "comparison":
      return { ...section, data: { ...section.data, rows: section.data.rows.filter((row) => fitsDestination(row.feature, to)) } };
    case "size_guide":
      return { ...section, data: { ...section.data, note: copyFor(section.data.note, to) } };
    case "statement":
      return fitsDestination(section.data.quote, to) ? section : null;
    default:
      return section;
  }
}
