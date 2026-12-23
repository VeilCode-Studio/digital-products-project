import type { Section } from "./store-page";
import type { AbroadCountry, DeliveryOptions, ShipCountry } from "./shipping-countries";

// Merchants write their own shipping words on a page ("US shipping $8.06", "Arrives in 7–13 days"), and those
// describe delivery in the United States. When a shopper picks another country, whatever only holds for the US
// is left out, and the live price and dates for their country speak instead. Safe to import from the browser.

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

export type Destination = { country: ShipCountry; /** The store pays for delivery there. */ free: boolean };
export function destinationIn(options: DeliveryOptions, country: ShipCountry): Destination {
  return { country, free: !!options.abroad?.find((entry) => entry.code === country)?.free };
}

/** Whether a short piece of text is still true for an order going to this country. */
export function fitsDestination(text: string, { country, free }: Destination) {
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

/** The text without the sentences that only hold for the United States. */
export function copyFor(text: string, to: Destination) {
  if (to.country === "US" || !SHIPPING.test(text)) return text;
  return text.split(/(\n\s*\n)/).map((paragraph) => {
    if (!paragraph.trim()) return paragraph;
    // Sentences, and the "A · B" pieces of an announcement bar.
    return paragraph.split(/(?<=[.!?])(?<!\bU\.S\.)\s+|\s+(?=[·|•]\s)/)
      .filter((piece) => fitsDestination(piece, to)).join(" ").replace(/^\s*[·|•]\s*/, "");
  }).join("").trim();
}

/** A titled item: gone when its title is US-only, or when its words about shipping were all it said. */
function itemFor<T extends { title: string; text: string }>(item: T, to: Destination): T[] {
  if (!fitsDestination(item.title, to)) return [];
  const text = copyFor(item.text, to);
  return item.text && !text && SHIPPING.test(item.title) ? [] : [{ ...item, text }];
}

/** A page section as a shopper in this country should read it, or null when all of it was about the US. */
export function sectionFor(section: Section, to: Destination): Section | null {
  if (to.country === "US") return section;
  switch (section.type) {
    case "guarantee": {
      // The store's US rates are listed here too, so a shipping title without words has nothing left to say.
      if (!fitsDestination(section.data.title, to)) return null;
      const text = copyFor(section.data.text, to);
      return !text && (section.data.text || SHIPPING.test(section.data.title)) ? null : { ...section, data: { ...section.data, text } };
    }
    case "faq": {
      const items = section.data.items.flatMap((item) => {
        // Read together, since "To the United States" only means delivery next to its question.
        if (!fitsDestination(item.question, to) || (SHIPPING.test(item.question) && !fitsDestination(`${item.question} ${item.answer}`, to))) return [];
        const answer = copyFor(item.answer, to);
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
