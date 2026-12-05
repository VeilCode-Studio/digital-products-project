import type { Media } from "./store-page";
import type { StoreMediaFile } from "./store-media";

type Link = NonNullable<Media["forOption"]>;

/** The gallery for a choice of options: photos linked to chosen values first, then unlinked ones. */
export function galleryFor(gallery: Media[], selected: Record<string, string>) {
  const hasOwn = (name: string) => gallery.some((entry) => entry.forOption?.name === name && entry.forOption.value === selected[name]);
  const matches = gallery.filter((entry) => entry.forOption && selected[entry.forOption.name] === entry.forOption.value);
  const rest = gallery.filter((entry) => !matches.includes(entry) && (!entry.forOption || !hasOwn(entry.forOption.name)));
  return [...matches, ...rest];
}

/**
 * A choice in the store editor's Media tab: the chosen files join the gallery (or stay where they are),
 * linked to an option value or not. Returns the new gallery and how many didn't fit.
 */
export function applyToGallery(gallery: Media[], files: Pick<StoreMediaFile, "path" | "kind" | "poster">[], link: Link | null, max: number) {
  const next = [...gallery];
  let skipped = 0;
  for (const file of files) {
    const at = next.findIndex((entry) => entry.path === file.path);
    const current: Media = at >= 0 ? next[at] : { path: file.path, kind: file.kind, alt: "", poster: file.kind === "video" ? file.poster ?? null : null };
    const entry: Media = { path: current.path, kind: current.kind, alt: current.alt, poster: current.poster, ...(link ? { forOption: link } : {}) };
    if (at >= 0) next[at] = entry;
    else if (next.length < max) next.push(entry);
    else skipped++;
  }
  return { gallery: next, skipped };
}

/** The gallery with each colour link changed by `change`; returning null unlinks the photo. */
export function relinkGallery(gallery: Media[], change: (link: Link) => Link | null): Media[] {
  return gallery.map((entry) => {
    if (!entry.forOption) return entry;
    const link = change(entry.forOption);
    if (link === entry.forOption) return entry;
    const plain: Media = { path: entry.path, kind: entry.kind, alt: entry.alt, poster: entry.poster };
    return link ? { ...plain, forOption: link } : plain;
  });
}

/**
 * Gallery photos linked to something the product doesn't offer, in words an owner can act on:
 * an option without a name yet, or a colour or option that has since been removed.
 */
export function galleryLinkProblems(gallery: Media[], options: { name: string; values: string[] }[]) {
  const unnamed: string[] = [];
  const stale: string[] = [];
  gallery.forEach((entry, index) => {
    const link = entry.forOption;
    if (!link) return;
    const photo = index === 0 ? "The main photo" : `Gallery photo ${index + 1}`;
    if (!link.name.trim()) { unnamed.push(`${photo} is linked to “${link.value}”, but that option has no name yet. Name it (for example “Colour”) under Options on the Product tab.`); return; }
    const option = options.find((candidate) => candidate.name.trim() === link.name);
    if (!option?.values.includes(link.value)) stale.push(`${photo} is linked to ${link.name}: ${link.value}, which this product no longer offers. Select it in the Media tab to link it to another choice, or to every colour.`);
  });
  return { unnamed, stale };
}
