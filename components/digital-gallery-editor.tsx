"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Images, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DIGITAL_GALLERY_LIMIT, digitalGallerySrc } from "@/lib/digital-gallery";
import { COVER_UPLOAD_LIMIT } from "@/lib/upload-limits";
import "./digital-gallery-editor.css";

export type ShowcaseEntry = { key: string; path: string; index: number } | { key: string; file: File };

function ImagePreview({ entry, productId, revision }: { entry: ShowcaseEntry; productId: string; revision: number }) {
  const preview = useRef<HTMLImageElement>(null);
  const file = "file" in entry ? entry.file : null;
  useEffect(() => {
    const image = preview.current;
    if (!file || !image) return;
    const url = URL.createObjectURL(file);
    image.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const src = "index" in entry ? digitalGallerySrc(productId, revision, entry.index, true) : undefined;
  // eslint-disable-next-line @next/next/no-img-element -- Uploaded files use local object URLs.
  return <img ref={preview} src={src} alt="" />;
}

export function DigitalGalleryEditor({ entries, setEntries, productId, revision, disabled }: {
  entries: ShowcaseEntry[];
  setEntries: (entries: ShowcaseEntry[]) => void;
  productId: string;
  revision: number;
  disabled: boolean;
}) {
  const id = useId();
  const [error, setError] = useState("");

  function move(index: number, to: number) {
    const next = [...entries];
    const [entry] = next.splice(index, 1);
    next.splice(to, 0, entry);
    setEntries(next);
  }

  return <div className="digital-gallery-editor">
    <div className="digital-gallery-editor-heading">
      <Images size={21} aria-hidden="true" />
      <div>
        <label htmlFor={id}>Showcase images</label>
        <p id={`${id}-help`}>Add up to six optional screenshots or product previews. PNG, JPEG or WebP, up to 3 MB each.</p>
      </div>
    </div>
    {entries.length > 0 && <ol className="digital-gallery-editor-list">
      {entries.map((entry, index) => <li key={entry.key}>
        <div className="digital-gallery-editor-thumb"><ImagePreview entry={entry} productId={productId} revision={revision} /></div>
        <span>{`Image ${index + 1}`}</span>
        <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move image ${index + 1} earlier`} disabled={disabled || index === 0} onClick={() => move(index, index - 1)}><ChevronUp /></Button>
        <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move image ${index + 1} later`} disabled={disabled || index === entries.length - 1} onClick={() => move(index, index + 1)}><ChevronDown /></Button>
        <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove image ${index + 1}`} disabled={disabled} onClick={() => setEntries(entries.filter(item => item.key !== entry.key))}><X /></Button>
      </li>)}
    </ol>}
    <Input id={id} type="file" accept="image/png,image/jpeg,image/webp" multiple aria-describedby={`${id}-help`} disabled={disabled || entries.length >= DIGITAL_GALLERY_LIMIT} onChange={event => {
      const files = Array.from(event.currentTarget.files ?? []);
      event.currentTarget.value = "";
      setError("");
      if (files.length + entries.length > DIGITAL_GALLERY_LIMIT) return setError("Choose up to six showcase images.");
      if (files.some(file => !file.size || file.size > COVER_UPLOAD_LIMIT || !/\.(png|jpe?g|webp)$/i.test(file.name))) return setError("Choose PNG, JPEG or WebP images between 1 byte and 3 MB.");
      setEntries([...entries, ...files.map(file => ({ key: crypto.randomUUID(), file }))]);
    }} />
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
