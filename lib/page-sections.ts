import type { SitePage, SiteSection } from "./store-site";

// Custom pages come in two kinds: plain text (body), or section blocks like the homepage's. A page keeps
// both, so an owner can go back to their text without losing the blocks, and the other way round.

export type TextBlock = { type: "h" | "p" | "list"; text: string[] };
/**
 * Page text is plain text. A blank line starts a new paragraph, a line starting with "## " is a
 * heading and lines starting with "- " form a list. Nothing is interpreted as HTML.
 */
export function pageBlocks(body: string): TextBlock[] {
  return body
    .split(/\n\s*\n/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .flatMap((chunk): TextBlock[] => {
      const lines = chunk.split("\n").map((l) => l.trim());
      if (lines.every((l) => /^[-•*]\s+/.test(l)))
        return [{ type: "list", text: lines.map((l) => l.replace(/^[-•*]\s+/, "")) }];
      if (/^#{1,3}\s+/.test(lines[0]))
        return [
          { type: "h", text: [lines[0].replace(/^#{1,3}\s+/, "")] },
          ...(lines.length > 1 ? [{ type: "p" as const, text: [lines.slice(1).join(" ")] }] : []),
        ];
      return [{ type: "p", text: [lines.join(" ")] }];
    });
}

/** The blocks a page shows, or null when it shows its plain text. */
export const pageSections = (page: Pick<SitePage, "sections" | "plain">): SiteSection[] | null =>
  page.sections?.length && !page.plain ? page.sections : null;

/** The words on a page, for search descriptions and word counts. */
export function pageText(page: Pick<SitePage, "body" | "sections" | "plain">): string {
  const sections = pageSections(page)?.filter((s) => s.enabled);
  if (!sections) return page.body;
  const words = sections.flatMap((s) => [
    s.text,
    s.note,
    ...(s.type === "values" && s.layout !== "columns" ? [] : (s.items ?? []).flatMap((item) => [item.title, item.text])),
  ]);
  const text = words.filter((w) => w?.trim()).join("\n\n");
  return text || sections.map((s) => s.title).filter(Boolean).join(". ");
}

const TEXT_MAX = 1800;
/** Splits long text at paragraphs, then at spaces, so every part fits a block. */
function fitText(text: string): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > TEXT_MAX) {
    const head = rest.slice(0, TEXT_MAX);
    const at = [head.lastIndexOf("\n\n"), head.lastIndexOf(". ") + 1, head.lastIndexOf(" ")].find((i) => i > TEXT_MAX / 3) ?? TEXT_MAX;
    parts.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  return rest ? [...parts, rest] : parts;
}

/**
 * A page's first blocks, made from its own title and text so nothing has to be typed again: an opening
 * block, a text block for each heading, and a row of products. Null when the text has too many parts.
 */
export function sectionsFromPage(page: Pick<SitePage, "title" | "body">, newId: (type: string) => string, max: number): SiteSection[] | null {
  const blocks = pageBlocks(page.body);
  const lead = blocks[0]?.type === "p" && blocks[0].text[0].length <= 400 ? blocks.shift()!.text[0] : "";
  const parts: { title: string; text: string }[] = [];
  for (const block of blocks) {
    if (block.type === "h") {
      parts.push({ title: block.text[0].slice(0, 160), text: "" });
      continue;
    }
    if (!parts.length) parts.push({ title: "", text: "" });
    const words = block.type === "list" ? block.text.map((line) => `• ${line}`).join("\n") : block.text[0];
    const last = parts[parts.length - 1];
    last.text = last.text ? `${last.text}\n\n${words}` : words;
  }
  const texts = parts
    .filter((part) => part.text)
    .flatMap((part) => fitText(part.text).map((text, i) => ({ title: i ? "" : part.title, text })));
  if (texts.length + 2 > max) return null;
  return [
    { id: newId("hero"), type: "hero", enabled: true, title: page.title, text: lead, layout: "right", button: { label: "Shop the collection", target: "shop" } },
    ...texts.map((part) => ({ id: newId("story"), type: "story" as const, enabled: true, ...part })),
    { id: newId("products"), type: "products", enabled: true, title: "A few of our favourites", text: "", layout: "simple", button: { label: "Shop all", target: "shop" } },
  ];
}
