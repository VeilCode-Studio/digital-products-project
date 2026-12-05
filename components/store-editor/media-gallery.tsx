"use client";
import { useState } from "react";
import { toast } from "sonner";
import { ImagePlus, Link2, X } from "lucide-react";
import type { Media } from "@/lib/store-page";
import type { StoreMediaFile } from "@/lib/store-media";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { applyToGallery } from "@/lib/product-gallery";
import { MediaLibrary } from "./media";
import type { OptionDraft } from "./draft";

type Link = NonNullable<Media["forOption"]>;
const NO_LINK = "none";
const encode = (link: Link) => JSON.stringify([link.name, link.value]);
const decode = (value: string): Link | null => {
  if (value === NO_LINK) return null;
  const [name, value_] = JSON.parse(value) as [string, string];
  return { name, value: value_ };
};

/**
 * The Media tab: every file of the store, and a bar to put the selected ones in the product gallery,
 * optionally linked to a colour (or any option value) so shoppers see them when they choose it.
 */
export function MediaGallery({ gallery, options, max, onChange, onAddOptions }: {
  /** The hero's gallery, or null when the page has no hero section. */
  gallery: Media[] | null; options: OptionDraft[]; max: number; onChange: (gallery: Media[]) => void;
  /** Opens the tab where options like Colour are added. */
  onAddOptions?: () => void;
}) {
  const [selected, setSelected] = useState<StoreMediaFile[]>([]);
  const [link, setLink] = useState(NO_LINK);
  // Only named options can be linked: a link to "Brown" of an option without a name would mean nothing to shoppers.
  const named = options.filter((option) => option.name.trim());
  const unnamed = options.find((option) => !option.name.trim() && option.values.some(Boolean));
  const links = named.flatMap((option) => option.values.filter(Boolean).map((value) => ({ value: encode({ name: option.name.trim(), value }), label: `${option.name.trim()}: ${value}` })));
  const linkItems = [{ value: NO_LINK, label: "Every colour (not linked)" }, ...links];
  const inGallery = (path: string) => gallery?.findIndex((entry) => entry.path === path) ?? -1;
  const someIn = selected.some((file) => inGallery(file.path) >= 0);
  const allIn = selected.length > 0 && selected.every((file) => inGallery(file.path) >= 0);

  const toggle = (file: StoreMediaFile) =>
    setSelected((list) => list.some((item) => item.path === file.path) ? list.filter((item) => item.path !== file.path) : [...list, file]);
  const apply = () => {
    if (!gallery) return;
    const result = applyToGallery(gallery, selected, decode(link), max);
    onChange(result.gallery);
    if (result.skipped) toast.warning(`The gallery holds ${max} items`, { description: `${result.skipped} ${result.skipped === 1 ? "file wasn't" : "files weren't"} added. Remove some first.` });
    else toast.success(allIn ? "Gallery updated" : "Added to the gallery");
    setSelected([]);
  };
  const remove = () => {
    if (!gallery) return;
    onChange(gallery.filter((entry) => !selected.some((file) => file.path === entry.path)));
    setSelected([]);
  };

  return <>
    {gallery
      ? <p className="se-note"><ImagePlus size={15} aria-hidden /><span>Select photos to add them to the product gallery, where shoppers swipe through them. Link photos to a colour and choosing that colour brings them to the front.</span></p>
      : <p className="se-note"><ImagePlus size={15} aria-hidden /><span>Add the Hero and buy box section in the Page tab to give this product a gallery.</span></p>}
    <MediaLibrary
      manage
      selected={selected.map((file) => file.path)}
      onToggle={gallery ? toggle : undefined}
      onUploaded={(files) => gallery && setSelected((list) => [...list, ...files.filter((file) => !list.some((item) => item.path === file.path))])}
      tags={(file) => {
        const at = inGallery(file.path);
        if (at < 0) return null;
        const entry = gallery![at];
        return <>
          <span className="se-chip">{at === 0 ? "Main photo" : `Gallery ${at + 1}`}</span>
          {entry.forOption && <span className="se-chip se-chip-link"><Link2 size={10} aria-hidden />{entry.forOption.value}</span>}
        </>;
      }}
    />
    {gallery && selected.length > 0 && <div className="se-gallery-bar" role="region" aria-label="Selected files">
      <strong>{selected.length} selected</strong>
      {links.length > 0 && <Select items={linkItems} value={link} onValueChange={(next) => setLink(next ? String(next) : NO_LINK)}>
        <SelectTrigger className="se-gallery-link" aria-label="Show these for"><SelectValue /></SelectTrigger>
        <SelectContent>{linkItems.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
      </Select>}
      {!links.length && <span className="se-gallery-bar-hint">
        <Link2 size={14} aria-hidden />
        {unnamed
          ? <>To link photos to {unnamed.values.filter(Boolean).slice(0, 2).join(" or ")}, first name that option (for example “Colour”).</>
          : <>To show photos for a colour, first give the product a Colour option.</>}
        {onAddOptions && <button type="button" className="se-text-button" onClick={onAddOptions}>{unnamed ? "Name it" : "Add options"}</button>}
      </span>}
      <span className="se-gallery-bar-actions">
        {someIn && <button type="button" className="button secondary small action-delete" onClick={remove}>Remove from gallery</button>}
        <button type="button" className="button primary small" onClick={apply}>{allIn ? "Update gallery" : "Add to gallery"}</button>
        <button type="button" className="se-icon-button" aria-label="Clear selection" onClick={() => setSelected([])}><X size={15} aria-hidden /></button>
      </span>
    </div>}
  </>;
}
