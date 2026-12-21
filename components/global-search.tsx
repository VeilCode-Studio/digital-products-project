"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { ArrowRight, Clock, CornerDownLeft, Loader2, Search, SearchX } from "lucide-react";
import { ADMIN_LINKS } from "./admin-nav";
import { FEATURE_NAV, type PlatformFeatureFlags } from "@/lib/platform-feature-definitions";
import { APP_NAV, type AppKey } from "@/lib/apps";
import {
  cleanQuery, EXTRA_PAGES, groupHits, MIN_QUERY, rankPages, type SearchHit,
} from "@/lib/global-search-shared";
// Loaded here, not by a layout: every page with the admin frame shows this search.
import "@/app/admin/search.css";

const RECENT_KEY = "podstore.search.recent";
type Remote = { q: string; hits: SearchHit[]; failed: boolean };

function readRecent(): SearchHit[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(parsed) ? (parsed as SearchHit[]).filter((hit) => typeof hit?.href === "string" && typeof hit?.title === "string").slice(0, 5) : [];
  } catch { return []; }
}
function remember(hit: SearchHit) {
  try {
    const next = [hit, ...readRecent().filter((entry) => entry.id !== hit.id)].slice(0, 5);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch { /* storage can be blocked; recents are a nicety */ }
}

/** Search across the whole workspace: pages and shortcuts instantly, records (products, orders, codes...) from the server. */
export function GlobalSearch({ featureFlags, apps, platformWorkspace = false }: { featureFlags?: PlatformFeatureFlags; apps?: readonly AppKey[]; platformWorkspace?: boolean }) {
  const router = useRouter();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [active, setActive] = useState(0);
  const [remote, setRemote] = useState<Remote>({ q: "", hits: [], failed: false });
  const [recent, setRecent] = useState<SearchHit[]>([]);
  const listRef = useRef<HTMLDivElement>(null);
  const q = cleanQuery(input);
  const searching = q.length >= MIN_QUERY;

  // The pages this workspace actually has, filtered the way the sidebar filters them.
  const pages = useMemo<SearchHit[]>(() => {
    const visible = (href: string) =>
      (platformWorkspace || href !== "/admin/go-live") &&
      (!FEATURE_NAV[href] || featureFlags?.[FEATURE_NAV[href]!] !== false) &&
      (!APP_NAV[href] || !apps || apps.includes(APP_NAV[href]!));
    const links = ADMIN_LINKS.filter((link) => visible(link.href)).map((link) => ({ href: link.href, title: link.label, hint: "Page", keywords: "", group: "pages" as const }));
    const extras = EXTRA_PAGES.filter((page) => visible(page.href));
    return [...links, ...extras].map((page, index) => ({ id: `page:${index}:${page.href}`, group: page.group, title: page.title, subtitle: page.hint, href: page.href }));
  }, [featureFlags, apps, platformWorkspace]);

  function openPalette() { setRecent(readRecent()); setOpen(true); }
  function closePalette() { setOpen(false); setInput(""); setActive(0); }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (open) closePalette(); else openPalette();
        return;
      }
      const target = event.target as HTMLElement | null;
      const typing = !!target && (target.isContentEditable || /^(input|textarea|select)$/i.test(target.tagName));
      if (event.key === "/" && !typing && !open && !event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); openPalette(); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Records come from the server, a moment after typing stops; an older answer never overwrites a newer question.
  useEffect(() => {
    if (!open || !searching) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/admin/search?q=${encodeURIComponent(q)}`, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("search failed");
        const body = (await response.json()) as { hits?: SearchHit[] };
        setRemote({ q, hits: Array.isArray(body.hits) ? body.hits : [], failed: false });
      } catch (error) {
        if ((error as Error).name !== "AbortError") setRemote({ q, hits: [], failed: true });
      }
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [open, q, searching]);

  const answered = remote.q === q;
  const hits = useMemo<SearchHit[]>(() => {
    if (!searching) return [...recent, ...pages.filter((page) => page.group === "pages" && page.subtitle === "Page" && !recent.some((r) => r.href === page.href)).slice(0, 8)];
    const local = rankPages(pages.map((page) => ({ ...page, hint: page.subtitle ?? "", keywords: EXTRA_PAGES.find((extra) => extra.title === page.title)?.keywords ?? "" })), q, 7);
    return [...local, ...(answered ? remote.hits : [])];
  }, [searching, recent, pages, q, answered, remote.hits]);
  const sections = useMemo(() => {
    if (searching) return groupHits(hits);
    const jump = hits.slice(recent.length);
    return [
      ...(recent.length ? [{ group: "pages" as const, label: "Recent", hits: hits.slice(0, recent.length) }] : []),
      { group: "pages" as const, label: "Jump to", hits: jump },
    ];
  }, [searching, hits, recent.length]);
  const flat = sections.flatMap((section) => section.hits);
  const current = Math.min(active, Math.max(flat.length - 1, 0));

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [current, flat.length, open]);

  function go(hit: SearchHit) { remember(hit); closePalette(); router.push(hit.href); }
  function onInputKey(event: React.KeyboardEvent) {
    if (event.key === "ArrowDown") { event.preventDefault(); setActive((flat.length ? (current + 1) % flat.length : 0)); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setActive(flat.length ? (current - 1 + flat.length) % flat.length : 0); }
    else if (event.key === "Enter" && flat[current]) { event.preventDefault(); go(flat[current]); }
  }

  const waiting = searching && !answered && !remote.failed;
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => (next ? openPalette() : closePalette())}>
      <button type="button" className="gs-trigger" onClick={openPalette} aria-label="Search the workspace" aria-keyshortcuts="Control+K Meta+K">
        <Search size={16} aria-hidden="true" />
        <span className="gs-trigger-text">Search</span>
        <kbd className="gs-kbd" aria-hidden="true">Ctrl K</kbd>
      </button>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="gs-backdrop" />
        <DialogPrimitive.Popup className="gs-panel" aria-label="Search the workspace">
          <DialogPrimitive.Title className="gs-sr">Search the workspace</DialogPrimitive.Title>
          <div className="gs-input-row">
            <Search size={18} aria-hidden="true" />
            <input
              className="gs-input" value={input} autoFocus autoComplete="off" spellCheck={false}
              placeholder="Search products, orders, codes, subscribers, pages…"
              role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
              aria-activedescendant={flat[current] ? `${listId}-${current}` : undefined}
              onChange={(event) => { setInput(event.target.value); setActive(0); }} onKeyDown={onInputKey}
            />
            {waiting ? <Loader2 size={16} className="gs-spin" aria-label="Searching" /> : <kbd className="gs-kbd">Esc</kbd>}
          </div>
          <div className="gs-list" id={listId} role="listbox" ref={listRef} aria-label="Results">
            {sections.map((section) => (
              <div key={section.group + section.label} role="group" aria-label={section.label}>
                <div className="gs-group">{section.label === "Recent" ? <Clock size={12} aria-hidden="true" /> : null}{section.label}</div>
                {section.hits.map((hit) => {
                  const index = flat.indexOf(hit);
                  return (
                    <Link key={hit.id} id={`${listId}-${index}`} href={hit.href} role="option" aria-selected={index === current} data-active={index === current}
                      className="gs-item" onMouseMove={() => index !== current && setActive(index)}
                      onClick={(event) => { if (event.metaKey || event.ctrlKey || event.shiftKey) return; event.preventDefault(); go(hit); }}>
                      <span className="gs-item-main"><strong>{hit.title}</strong>{hit.subtitle && <small>{hit.subtitle}</small>}</span>
                      {hit.badge && <span className="gs-badge">{hit.badge}</span>}
                      <ArrowRight size={14} className="gs-go" aria-hidden="true" />
                    </Link>
                  );
                })}
              </div>
            ))}
            {searching && !flat.length && (
              <div className="gs-empty" role="status">
                {waiting ? <><Loader2 size={20} className="gs-spin" /><p>Searching…</p></> : <><SearchX size={22} aria-hidden="true" /><p><strong>Nothing matches “{q}”</strong></p><p>Try an email, a product name, a discount code or a page like “refunds”.</p></>}
              </div>
            )}
            {searching && remote.failed && answered && <div className="gs-note" role="status">Records couldn’t be searched just now. Pages still work.</div>}
          </div>
          <div className="gs-foot" aria-hidden="true">
            <span><kbd className="gs-kbd">↑</kbd><kbd className="gs-kbd">↓</kbd> to move</span>
            <span><kbd className="gs-kbd"><CornerDownLeft size={11} /></kbd> to open</span>
            <span className="gs-foot-end">Searches this workspace only</span>
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
