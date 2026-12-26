"use client";
import { useEffect, useId, useImperativeHandle, useRef, useState, type Ref } from "react";
import { Bold, Braces, Italic, Link2, List, ListOrdered, Strikethrough, Underline } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { bodyEditorHtml, DELIMITER, literal, literalLine, safeHref, type Mark } from "@/lib/email-rich-text";

export type Variable = { token: string; label: string; hint: string };
export type BodyEditorHandle = { insert: (text: string) => void };

const MARK_TAGS: Record<string, Mark> = { B: "b", STRONG: "b", I: "i", EM: "i", U: "u", S: "s", STRIKE: "s", DEL: "s" };
const BLOCK = /^(P|DIV|H[1-6]|UL|OL|LI|BLOCKQUOTE|SECTION|ARTICLE|PRE)$/;

/** What is in the editor, as the marked-up text that gets saved. Anything else a browser adds is dropped. */
export function readBody(root: Node): string {
  const blocks: string[] = [];
  const inline = (node: Node, active: Mark[]): string => {
    if (node.nodeType === 3) return literal((node.textContent ?? "").replace(/[\u00a0\n]/g, " "));
    if (!(node instanceof HTMLElement)) return "";
    if (node.tagName === "BR") return "\n";
    const mark = MARK_TAGS[node.tagName], add = mark && !active.includes(mark) ? mark : null;
    const inside = [...node.childNodes].map((c) => inline(c, add ? [...active, add] : active)).join("");
    if (!inside.trim()) return inside;
    if (add) return DELIMITER[add] + inside + DELIMITER[add];
    const href = node.tagName === "A" ? safeHref(node.getAttribute("href") ?? "") : null;
    return href ? `[${inside}](${href.replace(/\)/g, "%29")})` : inside;
  };
  const walk = (parent: Node, prefix: string) => {
    let line = "";
    const flush = () => {
      const text = line.split("\n").map((l) => literalLine(l.trim())).join("\n").replace(/\n{2,}/g, "\n").trim();
      if (text) blocks.push(prefix ? prefix + text.replace(/\n/g, " ") : text);
      line = "";
    };
    for (const node of parent.childNodes) {
      const tag = node instanceof HTMLElement ? node.tagName : "";
      if (!BLOCK.test(tag)) { line += inline(node, []); continue; }
      flush();
      if (tag === "UL" || tag === "OL") {
        const from = blocks.length;
        let n = 0;
        for (const item of node.childNodes) {
          if (item.nodeName === "UL" || item.nodeName === "OL") { walk(item, "- "); continue; }
          n++; walk(item, tag === "OL" ? `${n}. ` : "- ");
        }
        const items = blocks.splice(from);
        if (items.length) blocks.push(items.join("\n"));
      } else walk(node, /^H[12]$/.test(tag) ? "## " : /^H[3-6]$/.test(tag) ? "### " : prefix);
    }
    flush();
  };
  walk(root, "");
  return blocks.join("\n\n");
}

const STYLES = [{ value: "p", label: "Paragraph" }, { value: "h2", label: "Heading" }, { value: "h3", label: "Small heading" }];
const TOOLS = [["bold", "Bold", Bold], ["italic", "Italic", Italic], ["underline", "Underline", Underline], ["strikeThrough", "Strikethrough", Strikethrough]] as const;
const LISTS = [["insertUnorderedList", "Bulleted list", List], ["insertOrderedList", "Numbered list", ListOrdered]] as const;

/** The email's text as its reader will see it, with a toolbar. Mount it again (by key) to show another email. */
export function EmailBodyEditor({ value, onChange, onFocus, variables, labelledBy, ref }: {
  value: string; onChange: (body: string) => void; onFocus: () => void; variables: Variable[]; labelledBy: string; ref?: Ref<BodyEditorHandle>;
}) {
  const box = useRef<HTMLDivElement>(null), range = useRef<Range | null>(null);
  const [html] = useState(() => bodyEditorHtml(value) || "<p><br></p>");
  const [on, setOn] = useState<Record<string, boolean>>({});
  const [style, setStyle] = useState("p");
  const [linking, setLinking] = useState(false);
  const [href, setHref] = useState("");
  const [bad, setBad] = useState(false);
  const linkId = useId();

  useEffect(() => {
    const look = () => {
      const selection = document.getSelection(), root = box.current;
      if (!root || !selection?.rangeCount || !root.contains(selection.anchorNode)) return;
      range.current = selection.getRangeAt(0).cloneRange();
      setOn(Object.fromEntries([...TOOLS, ...LISTS].map(([command]) => [command, document.queryCommandState(command)])));
      const block = document.queryCommandValue("formatBlock").toLowerCase();
      setStyle(block === "h2" || block === "h3" ? block : "p");
    };
    document.addEventListener("selectionchange", look);
    return () => document.removeEventListener("selectionchange", look);
  }, []);

  const changed = () => { if (box.current) onChange(readBody(box.current)); };
  /** Puts the cursor back where it was (a menu or the link box took it), then runs one editing command. */
  const run = (command: string, argument?: string) => {
    const root = box.current, selection = document.getSelection();
    if (!root || !selection) return;
    root.focus({ preventScroll: true });
    const at = range.current;
    if (at && root.contains(at.startContainer)) { selection.removeAllRanges(); selection.addRange(at); }
    else { selection.selectAllChildren(root); selection.collapseToEnd(); }
    document.execCommand("styleWithCSS", false, "false");
    document.execCommand("defaultParagraphSeparator", false, "p");
    document.execCommand(command, false, argument);
    changed();
  };
  useImperativeHandle(ref, () => ({ insert: (text: string) => run("insertText", text) }));

  const linkAt = () => {
    const node = range.current?.startContainer;
    return (node instanceof Element ? node : node?.parentElement)?.closest("a") ?? null;
  };
  const openLink = (next: boolean) => { if (next) { setHref(linkAt()?.getAttribute("href") ?? ""); setBad(false); } setLinking(next); };
  /** With the cursor inside a link and nothing selected, the whole link is what's being changed. */
  const wholeLink = () => {
    const link = linkAt();
    if (link && range.current?.collapsed) { const all = document.createRange(); all.selectNodeContents(link); range.current = all; }
  };
  const applyLink = () => {
    const typed = href.trim(), url = safeHref(/^[a-z]+:/i.test(typed) ? typed : typed.includes("@") ? `mailto:${typed}` : `https://${typed}`);
    if (!typed || !url) { setBad(true); return; }
    wholeLink(); setLinking(false);
    if (range.current?.collapsed || !range.current) run("insertHTML", `<a href="${url.replace(/&/g, "&amp;")}">${typed.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</a>`);
    else run("createLink", url);
  };
  const tool = ([command, label, Icon]: (typeof TOOLS)[number] | (typeof LISTS)[number]) => (
    <button key={command} type="button" aria-label={label} title={label} aria-pressed={!!on[command]} onMouseDown={(e) => e.preventDefault()} onClick={() => run(command)}><Icon size={16} aria-hidden="true" /></button>
  );

  return (
    <div className="wa-body">
      <div className="wa-tools" role="toolbar" aria-label="Text formatting">
        <span>{TOOLS.map(tool)}</span>
        <Select items={STYLES} value={style} onValueChange={(v) => { if (v) { setStyle(String(v)); run("formatBlock", String(v)); } }}>
          <SelectTrigger className="wa-style" aria-label="Text style"><SelectValue /></SelectTrigger>
          <SelectContent>{STYLES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
        </Select>
        <span>{LISTS.map(tool)}</span>
        <Popover open={linking} onOpenChange={openLink}>
          <PopoverTrigger className="wa-tool" aria-label="Link" title="Link"><Link2 size={16} aria-hidden="true" /></PopoverTrigger>
          <PopoverContent className="wa-link" align="end" finalFocus={box}>
            <form onSubmit={(e) => { e.preventDefault(); applyLink(); }}>
              <label htmlFor={linkId}>Link to</label>
              <input id={linkId} value={href} maxLength={480} placeholder="https://" aria-invalid={bad} onChange={(e) => { setHref(e.target.value); setBad(false); }} />
              {bad && <p role="alert">Enter a web address starting with https://, or an email address.</p>}
              <div>
                {!!href && <button type="button" className="wa-link-off" onClick={() => { wholeLink(); setLinking(false); run("unlink"); }}>Remove</button>}
                <button type="submit" className="wa-link-on">Apply</button>
              </div>
            </form>
          </PopoverContent>
        </Popover>
        <DropdownMenu>
          <DropdownMenuTrigger className="wa-tool" aria-label="Insert a variable in the body" title="Insert variable"><Braces size={16} aria-hidden="true" /></DropdownMenuTrigger>
          <DropdownMenuContent className="wa-menu" align="end" finalFocus={box}>
            {variables.map((v) => <DropdownMenuItem key={v.token} onClick={() => run("insertText", v.token)}><span><strong>{v.label}</strong><small>{v.hint}</small></span></DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div ref={box} id="wa-body" className="wa-text" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-labelledby={labelledBy} spellCheck
        dangerouslySetInnerHTML={{ __html: html }} onInput={changed}
        onFocus={() => { document.execCommand("defaultParagraphSeparator", false, "p"); onFocus(); }}
        onClick={(e) => { if ((e.target as Element).closest("a")) e.preventDefault(); }}
        onDrop={(e) => e.preventDefault()}
        onPaste={(e) => {
          // Words only: a pasted page would bring its own fonts and colours.
          e.preventDefault();
          document.execCommand("insertText", false, e.clipboardData.getData("text/plain").replace(/\r\n/g, "\n"));
        }} />
    </div>
  );
}
