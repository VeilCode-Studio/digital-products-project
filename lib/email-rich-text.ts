// Formatted text for automation emails. It is stored as plain text with light marks, so emails written before
// formatting existed still read the same, and nothing but the tags below can ever reach an inbox:
//   **bold**  _italic_  ++underline++  ~~strike~~  [words](https://…)  ## Heading  ### Small heading  - item  1. item
// A blank line starts a new paragraph. A backslash keeps the character after it as it is.

export type Mark = "b" | "i" | "u" | "s";
export type Inline = { text: string } | { mark: Mark; children: Inline[] } | { href: string; children: Inline[] };
export type Block = { type: "p" | "h2" | "h3"; children: Inline[] } | { type: "ul" | "ol"; items: Inline[][] };

const MARKS: [string, Mark][] = [["**", "b"], ["++", "u"], ["~~", "s"], ["_", "i"]];
export const DELIMITER: Record<Mark, string> = { b: "**", u: "++", s: "~~", i: "_" };
const ESCAPABLE = /[\\*_~+\-#.(]/;
/** Links in an email go to secure pages, or open a new email. */
export const safeHref = (href: string) => (/^(https:\/\/|mailto:)[^\s"'<>]+$/i.test(href) && href.length <= 500 ? href : null);

/** Where `mark` closes, skipping escaped characters; -1 when it never does. */
function closing(source: string, from: number, mark: string) {
  for (let i = from; i < source.length; i++) {
    if (source[i] === "\\") { i++; continue; }
    if (source.startsWith(mark, i)) return i;
  }
  return -1;
}

export function parseInline(source: string): Inline[] {
  const out: Inline[] = [];
  let text = "";
  const flush = () => { if (text) out.push({ text }); text = ""; };
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === "\\" && i + 1 < source.length && ESCAPABLE.test(source[i + 1])) { text += source[++i]; continue; }
    const found = MARKS.find(([d]) => source.startsWith(d, i));
    if (found) {
      const [d, mark] = found, end = closing(source, i + d.length, d);
      if (end > i + d.length) { flush(); out.push({ mark, children: parseInline(source.slice(i + d.length, end)) }); i = end + d.length - 1; continue; }
    }
    if (c === "[") {
      const middle = closing(source, i + 1, "]("), end = middle < 0 ? -1 : source.indexOf(")", middle + 2);
      const href = end < 0 ? null : safeHref(source.slice(middle + 2, end));
      if (href && middle > i + 1) { flush(); out.push({ href, children: parseInline(source.slice(i + 1, middle)) }); i = end; continue; }
    }
    text += c;
  }
  flush();
  return out;
}

const kind = (line: string) => /^- /.test(line) ? "ul" : /^\d{1,3}\. /.test(line) ? "ol" : /^## /.test(line) ? "h2" : /^### /.test(line) ? "h3" : line.trim() ? "p" : null;

export function parseBody(body: string): Block[] {
  const blocks: Block[] = [];
  let open: { type: string; lines: string[] } | null = null;
  const close = () => {
    if (!open) return;
    const { type, lines } = open;
    if (type === "ul" || type === "ol") blocks.push({ type, items: lines.map((l) => parseInline(l.replace(/^(- |\d+\. )/, ""))) });
    else blocks.push({ type: "p", children: parseInline(lines.join("\n")) });
    open = null;
  };
  for (const line of body.replace(/\r\n/g, "\n").split("\n")) {
    const type = kind(line);
    if (type === "h2" || type === "h3") { close(); blocks.push({ type, children: parseInline(line.replace(/^#+ /, "").trim()) }); continue; }
    if (!type || (open && (open as { type: string }).type !== type)) close();
    if (type) { if (open) (open as { lines: string[] }).lines.push(line.trim()); else open = { type, lines: [line.trim()] }; }
  }
  close();
  return blocks;
}

const escape = (value: string) => value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
type Fill = (text: string) => string;
const same: Fill = (text) => text;

export const inlineHtml = (nodes: Inline[], fill: Fill = same, link = ""): string => nodes.map((n) =>
  "text" in n ? escape(fill(n.text)).replace(/\n/g, "<br>")
    : "href" in n ? `<a href="${escape(n.href)}"${link}>${inlineHtml(n.children, fill, link)}</a>`
      : `<${n.mark}>${inlineHtml(n.children, fill, link)}</${n.mark}>`).join("");
const inlineText = (nodes: Inline[], fill: Fill): string => nodes.map((n) =>
  "text" in n ? fill(n.text) : "href" in n ? `${inlineText(n.children, fill)} (${n.href.replace(/^mailto:/i, "")})` : inlineText(n.children, fill)).join("");

/** The body as an inbox gets it: every style inline. */
export function bodyEmailHtml(blocks: Block[], fill: Fill) {
  const link = ' target="_blank" style="color:#171717;text-decoration:underline"';
  return blocks.map((b) => {
    if ("items" in b) return `<${b.type} style="margin:0 0 16px;padding:0 0 0 24px">${b.items.map((i) => `<li style="margin:0 0 6px">${inlineHtml(i, fill, link)}</li>`).join("")}</${b.type}>`;
    if (b.type === "p") return `<p style="margin:0 0 16px">${inlineHtml(b.children, fill, link)}</p>`;
    const size = b.type === "h2" ? "font-size:20px;line-height:28px" : "font-size:17px;line-height:25px";
    return `<${b.type} style="margin:8px 0 10px;${size};font-weight:700;color:#171717">${inlineHtml(b.children, fill, link)}</${b.type}>`;
  }).join("\n");
}
/** The body as plain text, one entry per block. */
export const bodyText = (blocks: Block[], fill: Fill): string[] => blocks.map((b) =>
  "items" in b ? b.items.map((item, i) => `${b.type === "ol" ? `${i + 1}.` : "-"} ${inlineText(item, fill)}`).join("\n") : inlineText(b.children, fill));
/** The body as the editor shows it. */
export const bodyEditorHtml = (body: string) => parseBody(body).map((b) =>
  "items" in b ? `<${b.type}>${b.items.map((i) => `<li>${inlineHtml(i)}</li>`).join("")}</${b.type}>` : `<${b.type}>${inlineHtml(b.children)}</${b.type}>`).join("");

/** Text typed by a person, with anything that would read as a mark kept as it is. */
export const literal = (text: string) => text.replace(/[\\*_~+]/g, "\\$&").replace(/\]\(/g, "]\\(");
/** The same for the start of a line, where "- ", "1. " and "## " mean something. */
export const literalLine = (line: string) => line.replace(/^(-|#{2,3}) /, "\\$1 ").replace(/^(\d{1,3})\. /, "$1\\. ");
