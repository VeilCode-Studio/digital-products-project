import type { Section } from "./store-page";
import type { AbroadCountry, DeliveryOptions, ShipCountry } from "./shipping-countries";

// Merchants write their own shipping words on a page ("US shipping $8.06", "Arrives in 7–13 days"), and those
// describe delivery in the United States. When a shopper picks another country, whatever only holds for the US
// is left out, and the live price and dates for their country speak instead. A typed US price is only shown while
// it says what the product's delivery setting says now: the price beside the buy button comes from the setting,
// and text typed under an older one would contradict it. Where the supplier prices US delivery live, typed prices
// and delivery days are always left out. lib/delivery-text.ts offers the merchant a correction for the same text.
// Safe to import from the browser.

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
const QUOTE_NOTE = /\b(?:supplier quote|quote checked)\b/i;
const CARRIER = /\b(?:CJ\s?Packet|LuWei|YunExpress|4PX|USPS|UPS|FedEx|DHL)\b/i;
/** Words with "free" in them that promise nothing about delivery. */
const OTHER_FREE = /\bfeel free\b|\bfree to\b|\b\w+-free\b|\bfree (?:gift|sample|trial)s?\b/gi;
const NOT_CARRIAGE_PRICE = /\binsur(?:ed|ance)\b|\bcustoms\b|\bdut(?:y|ies)\b/i;
const AMOUNT = /[$£€]\s?(\d[\d,]*(?:\.\d{1,2})?)(?!\d|\s*(?:off|value|gift|credit)\b)/gi;

/** What US delivery of a product costs now, from its settings. Amounts in minor units. */
export type UsDelivery = {
  /** The prices offered; 0 is free. Null: the supplier's live price, which no typed figure can match. Undefined: not known here. */
  prices?: number[] | null;
  /** The amount free US delivery starts from; null for none. Undefined: not known here. */
  freeFrom?: number | null;
};
const isFree = (us: UsDelivery) => !!us.prices?.includes(0);

export type Destination = {
  country: ShipCountry; /** The store pays for delivery there. */ free: boolean;
  /** A live US quote is shown, so typed US prices and delivery days step aside. */ live?: boolean;
  /** What US delivery costs now, so a typed price that says something else steps aside. */
  us?: UsDelivery;
};
export const LIVE_US: Destination = { country: "US", free: false, live: true };
/** A US shopper on one product's page. */
export const usDestination = ({ liveUs, us }: Pick<DeliveryOptions, "liveUs" | "us">): Destination => ({ country: "US", free: false, live: liveUs, us });
const asWritten = (to: Destination) => to.country === "US" && !to.live && !to.us;
const onlyAbroad = (text: string) => Object.values(NAMES).some((name) => name.test(text)) && !NAMES_US.test(text) && !NAMES_US_ANY_CASE.test(text);

/** Whether text states a US delivery price other than the product's own. `about`: it sits under a shipping title. */
export function wrongPrice(raw: string, us: UsDelivery, about = false) {
  const text = raw.replace(OTHER_FREE, "");
  if ((!about && !SHIPPING.test(text) && !CARRIER.test(text)) || SENDING_BACK.test(text) || NOT_CARRIAGE_PRICE.test(text) || onlyAbroad(text)) return false;
  const amounts = [...text.matchAll(AMOUNT)].map((match) => Math.round(Number(match[1].replace(/,/g, "")) * 100));
  const free = FREE_SHIPPING.test(text) || (FREE.test(text) && CARRIAGE.test(text));
  if (free && amounts.length && OVER.test(text)) {
    if (us.freeFrom === undefined) return isFree(us);
    // The amount it starts from, and any price named for smaller orders.
    return isFree(us) || us.freeFrom === null || !amounts.includes(us.freeFrom) || amounts.some((amount) => amount !== us.freeFrom && !!us.prices && !us.prices.includes(amount));
  }
  if (us.prices === undefined) return false;
  if (free) return !isFree(us);
  if (!amounts.length || !(about || CARRIAGE.test(text) || CARRIER.test(text))) return false;
  return !us.prices || amounts.some((amount) => !us.prices!.includes(amount));
}
const stale = (text: string, to: Destination, about = false) => (!!to.live && outdated(text, about)) || (!!to.us && wrongPrice(text, to.us, about));

/** Whether text states a US delivery price or time the live quote now gives. `about`: it sits under a shipping title. */
function outdated(text: string, about = false) {
  if (!about && !SHIPPING.test(text)) return false;
  if (SENDING_BACK.test(text)) return false;
  // Another country's figures are not the US quote's to replace.
  if (onlyAbroad(text)) return false;
  if (FREE_SHIPPING.test(text) || (FREE.test(text) && CARRIAGE.test(text))) return !(OVER.test(text) && PRICE.test(text));
  if (PRICE.test(text) && (about || CARRIAGE.test(text))) return true;
  if (!DAYS.test(text) || AFTER_ARRIVAL.test(text)) return false;
  return TRAVELLING.test(text) || (about && !MAKING.test(text) && !PREPARING.test(text));
}

/** Whether a title or question makes the text under it about delivery. */
const isAbout = (title: string) => SHIPPING.test(title) && !SENDING_BACK.test(title);

/** Text under its own title or question, which can say what "7–13 business days" is about. */
function copyUnder(title: string, text: string, to: Destination) {
  if (to.country !== "US" || !isAbout(title)) return copyFor(text, to);
  const kept = pieces(text, (piece) => !stale(piece, to, true));
  // Notes on how the typed figures were worked out mean nothing once those are gone.
  return kept === text ? text : pieces(kept, (piece) => !(to.live ? QUOTED : QUOTE_NOTE).test(piece));
}

function pieces(text: string, keep: (piece: string) => boolean) {
  return rewrite(text, (piece) => (keep(piece) ? piece : ""));
}
function rewrite(text: string, change: (piece: string) => string) {
  return text.split(/(\n\s*\n)/).map((paragraph) => {
    if (!paragraph.trim()) return paragraph;
    // Sentences, and the "A · B" pieces of an announcement bar.
    const all = paragraph.split(/(?<=[.!?])(?<!\bU\.S\.)\s+|\s+(?=[·|•]\s)/), kept = all.map(change);
    return kept.every((piece, at) => piece === all[at]) ? paragraph : kept.filter(Boolean).join(" ").replace(/^\s*[·|•]\s*/, "");
  }).join("").trim();
}

export function destinationIn(options: DeliveryOptions, country: ShipCountry): Destination {
  return { country, free: !!options.abroad?.find((entry) => entry.code === country)?.free };
}

/** Whether a short piece of text is still true for an order going to this country. */
export function fitsDestination(text: string, to: Destination) {
  const { country, free } = to;
  if (country === "US") return !stale(text, to);
  if (!SHIPPING.test(text)) return true;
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
  if (asWritten(to) || (!SHIPPING.test(text) && !CARRIER.test(text))) return text;
  return pieces(text, (piece) => fitsDestination(piece, to));
}

const dollars = (amount: number) => `$${(amount / 100).toFixed(amount % 100 ? 2 : 0)}`;
/** The same text with its delivery prices as they are now. Empty when nothing true is left to say, unless `required`. */
export function correctPrice(text: string, us: UsDelivery, title = "", required = false) {
  const about = !!title && isAbout(title), sentence = /[.!?]\s*$/.test(text), prices = us.prices ?? [];
  const low = prices.length ? Math.min(...prices) : null, several = new Set(prices).size > 1 ? "from " : "";
  const now = isFree(us) ? (sentence ? "US shipping is free." : "Free US shipping")
    : us.freeFrom && FREE.test(text) ? (sentence ? `US shipping is free over ${dollars(us.freeFrom)}.` : `Free US shipping over ${dollars(us.freeFrom)}`)
    : low !== null ? (sentence ? `US shipping is ${several}${dollars(low)}.` : `US shipping ${several}${dollars(low)}`) : "";
  let said = false;
  const changed = rewrite(text, (piece) => {
    if (!wrongPrice(piece, us, about)) return piece;
    if (said || !now) return "";
    said = true;
    return /^[·|•]/.test(piece) ? `${piece[0]} ${now}` : now;
  });
  if (changed === text) return text;
  return pieces(changed, (piece) => !QUOTE_NOTE.test(piece)) || (required ? (sentence ? "US shipping is calculated at checkout." : "Shipping calculated at checkout") : "");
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
      // The store's current US rates are listed here, except where a live quote gives them or for another country:
      // there, a shipping title without words has nothing left to say.
      const listed = to.country === "US" && !to.live;
      if (!fitsDestination(section.data.title, to)) return listed ? { ...section, data: { title: "Shipping to the United States", text: copyUnder("Shipping", section.data.text, to) } } : null;
      const text = copyUnder(section.data.title, section.data.text, to);
      if (listed) return { ...section, data: { ...section.data, text } };
      return !text && (section.data.text || SHIPPING.test(section.data.title)) ? null : { ...section, data: { ...section.data, text } };
    }
    case "faq": {
      const items = section.data.items.flatMap((item) => {
        // Read together, since "To the United States" only means delivery next to its question.
        if (!fitsDestination(item.question, to) || (to.country !== "US" && SHIPPING.test(item.question) && !fitsDestination(`${item.question} ${item.answer}`, to))) return [];
        const answer = copyUnder(item.question, item.answer, to);
        return answer ? [{ ...item, answer }] : [];
      });
      return items.length || !section.data.items.length ? { ...section, data: { ...section.data, items } } : null;
    }
    case "specs":
      return { ...section, data: { ...section.data, rows: section.data.rows.filter((row) => fitsDestination(`${row.label}: ${row.value}`, to)) } };
    case "hero":
      return { ...section, data: { ...section.data, headline: copyFor(section.data.headline, to), subheadline: copyFor(section.data.subheadline, to), badges: section.data.badges.filter((badge) => fitsDestination(badge, to)), highlights: section.data.highlights.filter((item) => fitsDestination(item, to)) } };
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
