"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronsUpDown, LoaderCircle, Search } from "lucide-react";
import { monaSans } from "@/app/studio-fonts";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { GoogleCategory } from "@/lib/google-taxonomy";
import "./google-fields.css";

// Picks one of Google's 5,595 product categories. The list lives on the server; this asks for matches as
// the merchant types, and names a saved ID when it opens.

const names = new Map<number, string>();
async function ask(query: string, signal?: AbortSignal): Promise<GoogleCategory[]> {
  const response = await fetch(`/api/admin/google-categories?${query}`, { signal });
  const body = (await response.json().catch(() => ({}))) as { categories?: GoogleCategory[]; error?: string };
  if (!response.ok || !body.categories) throw new Error(body.error ?? "Google's categories couldn't be loaded.");
  for (const category of body.categories) names.set(category.id, category.path);
  return body.categories;
}

/** "Clothing › Dresses" as its own name over its parents. */
export function CategoryName({ path }: { path: string }) {
  const parts = path.split(" > ");
  return <span className="gc-name"><strong>{parts.at(-1)}</strong>{parts.length > 1 && <small>{parts.slice(0, -1).join(" › ")}</small>}</span>;
}

export function GoogleCategoryPicker({ value, path, onChange, labelledBy, placeholder = "Choose a category", suggest = "" }: {
  value: number | undefined;
  /** The saved category's name, when the page already knows it. */
  path?: string | null;
  onChange: (next: GoogleCategory | null) => void;
  labelledBy: string;
  placeholder?: string;
  /** Searched when the list opens with nothing typed, e.g. the product's type. Never chosen by itself. */
  suggest?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ for: string; list: GoogleCategory[]; error?: string } | null>(null);
  const [active, setActive] = useState(0);
  const [, named] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const known = value ? path ?? names.get(value) ?? null : null;

  useEffect(() => {
    if (!value || known) return;
    const controller = new AbortController();
    void ask(`id=${value}`, controller.signal).then(() => named((n) => n + 1), () => {});
    return () => controller.abort();
  }, [value, known]);

  const text = query.trim() || suggest;
  useEffect(() => {
    if (!open || !text) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      ask(`q=${encodeURIComponent(text)}`, controller.signal).then(
        (matches) => { setFound({ for: text, list: matches }); setActive(0); },
        (error: Error) => { if (!controller.signal.aborted) setFound({ for: text, list: [], error: error.message }); },
      );
    }, 160);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [open, text]);

  const matches = text && found ? found.list : [];
  const choose = (category: GoogleCategory | null) => { onChange(category); setOpen(false); setQuery(""); };
  const move = (step: number) => {
    if (!matches.length) return;
    const next = (active + step + matches.length) % matches.length;
    setActive(next);
    list.current?.children[next]?.scrollIntoView({ block: "nearest" });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={`gc-trigger${value ? "" : " is-empty"}`} aria-labelledby={`${labelledBy} ${id}-value`}>
        <span id={`${id}-value`}>{value ? known ? <CategoryName path={known} /> : `Category ${value}` : placeholder}</span>
        <ChevronsUpDown size={15} aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="start" className={`${monaSans.variable} gc-popup`}>
        <div className="gc-search">
          <Search size={15} aria-hidden />
          <input
            role="combobox" aria-label="Search Google's categories" aria-expanded={matches.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list"
            aria-activedescendant={matches[active] ? `${id}-${matches[active].id}` : undefined}
            value={query} placeholder="Search, like dress, mug or tote" autoComplete="off" autoFocus
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") { event.preventDefault(); move(1); }
              else if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
              else if (event.key === "Enter") { event.preventDefault(); if (matches[active]) choose(matches[active]); }
            }}
          />
          {!!text && found?.for !== text && <LoaderCircle size={14} className="gc-spin" aria-label="Searching" />}
        </div>
        <ul ref={list} id={`${id}-list`} role="listbox" aria-label="Google categories">
          {matches.map((category, index) => (
            <li key={category.id} id={`${id}-${category.id}`} role="option" aria-selected={category.id === value} className={index === active ? "is-active" : ""}
              onMouseEnter={() => setActive(index)} onClick={() => choose(category)}>
              <CategoryName path={category.path} />
              {category.id === value && <Check size={15} aria-hidden />}
            </li>
          ))}
        </ul>
        {!text ? <p className="gc-note">Type what the product is. The closer the match, the better Google places it.</p>
          : found?.for === text && !matches.length && <p className="gc-note" role="status">{found.error ?? `Nothing matches “${text}”. Try a simpler word, like shirt.`}</p>}
        {value !== undefined && <button type="button" className="gc-clear" onClick={() => choose(null)}>Remove the category</button>}
      </PopoverContent>
    </Popover>
  );
}
