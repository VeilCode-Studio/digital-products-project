import { correctPrice, wrongPrice, type UsDelivery } from "./shipping-copy";
import { SECTION_LABELS, type SectionType } from "./store-page";

// Delivery prices a merchant typed on a product page that its delivery setting no longer charges. Shoppers aren't
// shown them (lib/shipping-copy.ts); this lists them for the merchant with a correction to accept, change or refuse.
// Nothing here is saved without their answer. Safe to import from the browser.

type Path = (string | number)[];
export type TypedDelivery = {
  /** Where the text sits in { tagline, page }. */
  path: Path; /** "Trust badges" */ where: string;
  /** The text as it is, and as it could read. An empty correction takes the text away. */
  was: string; now: string;
  /** The page needs words here, so it can't be emptied. */
  required?: true;
  /** The most characters that fit there. */
  max: number;
};
export type DeliveryCorrection = { productId: string; path: Path; was: string; now: string };
export type DeliveryAsk = { productId: string; name: string; live: boolean; /** "free", as the setting has it now. */ price: string; items: TypedDelivery[] };
export type DeliveryDocument = { tagline?: string | null; page: unknown };

const object = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null);
/** What gives a text its subject, when it doesn't name delivery itself. */
const SUBJECT: Record<string, string> = { text: "title", answer: "question", value: "label" };
const REQUIRED: Partial<Record<SectionType, string[]>> = {
  announcement: ["text"], showcase: ["headline"], statement: ["quote"], benefits: ["items.title"], features: ["items.title"],
  how_it_works: ["steps.title"], comparison: ["rows.feature"], specs: ["rows.label", "rows.value"], guarantee: ["title"], faq: ["items.question", "items.answer"], final_cta: ["headline"],
};
const NOT_WORDS = /^(?:id|type|path|poster|kind|icon|layout|tone|size|media|offers|endsAt|attribution|productIds|source|buttonLabel|watermark)$/;
const FIELD: Record<string, string> = { badges: "Trust badges", highlights: "Highlights", headline: "Headline", subheadline: "Short description" };

const MAX: Record<string, number> = { tagline: 200, badges: 40, highlights: 90, answer: 1_000 };
const dollars = (amount: number) => `$${(amount / 100).toFixed(amount % 100 ? 2 : 0)}`;
/** The price of US delivery now, in a few words. */
export function deliveryPrice({ prices, freeFrom }: UsDelivery) {
  if (prices?.includes(0)) return "free";
  const low = prices?.length ? Math.min(...prices) : null;
  return `${low === null ? prices === null ? "the supplier's live price" : "not set yet" : `${new Set(prices).size > 1 ? "from " : ""}${dollars(low)}`}${freeFrom ? `, free over ${dollars(freeFrom)}` : ""}`;
}

/** Every typed US delivery price in a product's words that differs from what it charges now. */
export function typedDelivery({ tagline, page }: DeliveryDocument, us: UsDelivery): TypedDelivery[] {
  const found: TypedDelivery[] = [];
  const check = (text: string, path: Path, where: string, title = "", required = false) => {
    if (!text.trim()) return;
    const now = correctPrice(text, us, title, required);
    if (now !== text) found.push({ path, where, was: text, now, max: MAX[String(path.findLast((step) => typeof step === "string"))] ?? Math.max(120, text.length), ...(required ? { required: true as const } : {}) });
  };
  check(tagline ?? "", ["tagline"], "Tagline");
  const sections = object(page)?.sections;
  for (const [index, entry] of (Array.isArray(sections) ? sections : []).entries()) {
    const section = object(entry), type = section?.type as SectionType;
    // Reviews are buyers' words, and hidden sections aren't on the page.
    if (!section || section.enabled === false || type === "reviews" || type === "related") continue;
    const visit = (value: unknown, path: Path, within: Record<string, unknown> | null) => {
      const key = String(path.findLast((step) => typeof step === "string")), field = path.slice(4).filter((step) => typeof step === "string").join(".");
      if (typeof value === "string") {
        const subject = SUBJECT[key] && within?.[SUBJECT[key]];
        check(value, path, (type === "hero" && FIELD[key]) || SECTION_LABELS[type] || "Page", typeof subject === "string" ? subject : "", !!REQUIRED[type]?.includes(field));
      } else if (Array.isArray(value)) value.forEach((item, at) => visit(item, [...path, at], within));
      else if (object(value)) for (const [name, item] of Object.entries(value as object)) if (!NOT_WORDS.test(name)) visit(item, [...path, name], object(value));
    };
    visit(section.data, ["page", "sections", index, "data"], null);
  }
  check(String(object(object(page)?.seo)?.description ?? ""), ["page", "seo", "description"], "Search description");
  // A badge that would only repeat another one goes instead.
  const said = new Set<string>();
  return found.map((item) => {
    const list = typeof item.path.at(-1) === "number" ? item.path.slice(0, -1).join() : "";
    if (!list || !item.now) return item;
    const twice = said.has(`${list}:${item.now}`) || (at(page, item.path.slice(1, -1)) as unknown[]).includes(item.now);
    said.add(`${list}:${item.now}`);
    return twice ? { ...item, now: "" } : item;
  });
}
const at = (root: unknown, path: Path): unknown => path.reduce<unknown>((value, step) => (value && typeof value === "object" ? (value as Record<string | number, unknown>)[step] : undefined), root);

/** The words with these corrections in them. Text that has changed since it was shown is left alone. */
export function correctDelivery<T extends DeliveryDocument>(document: T, corrections: Pick<DeliveryCorrection, "path" | "was" | "now">[]): T {
  const next = { ...document, page: JSON.parse(JSON.stringify(document.page)) as unknown }, emptied = new Set<unknown[]>();
  for (const { path, was, now } of corrections) {
    const holder = at(next, path.slice(0, -1)) as Record<string | number, unknown> | undefined, last = path.at(-1)!;
    if (!holder || holder[last] !== was || !Object.hasOwn(holder, last)) continue;
    holder[last] = now.trim();
    if (Array.isArray(holder) && !now.trim()) emptied.add(holder);
  }
  // Taken out together at the end, so no path moves while the others are written.
  for (const list of emptied) list.splice(0, list.length, ...list.filter((item) => item !== ""));
  return next;
}

/** Reads a merchant's answer to the question: null while they haven't been asked. */
export function parseDeliveryAnswer(value: unknown): DeliveryCorrection[] | null {
  const given = object(value)?.corrections;
  if (!Array.isArray(given)) return null;
  return given.slice(0, 1_000).flatMap((entry): DeliveryCorrection[] => {
    const row = object(entry), path = row?.path;
    const known = Array.isArray(path) && path.length > 0 && path.length <= 10 && (path[0] === "tagline" || path[0] === "page")
      && path.every((step) => typeof step === "string" ? /^[A-Za-z]+$/.test(step) : Number.isInteger(step) && step >= 0);
    return row && known && typeof row.productId === "string" && typeof row.was === "string" && typeof row.now === "string" && row.now.length <= 1_500
      ? [{ productId: row.productId, path: path as Path, was: row.was, now: row.now }] : [];
  });
}
