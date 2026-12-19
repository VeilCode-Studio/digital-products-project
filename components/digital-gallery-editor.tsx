"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Images, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DIGITAL_GALLERY_LIMIT, digitalGallerySrc } from "@/lib/digital-gallery";
import { COVER_UPLOAD_LIMIT, productUploadLimitLabel } from "@/lib/upload-limits";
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
  const input = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const canAdd = !disabled && entries.length < DIGITAL_GALLERY_LIMIT;
  const sizeLimit = productUploadLimitLabel("cover");

  function addImages(files: File[]) {
    if (disabled || !files.length) return;
    setError("");
    const remaining = DIGITAL_GALLERY_LIMIT - entries.length;
    if (files.length > remaining) {
      setError(remaining ? `You can add ${remaining} more ${remaining === 1 ? "image" : "images"}.` : "Remove an image to make room for another.");
      return;
    }
    const invalid = files.find(file => !file.size || file.size > COVER_UPLOAD_LIMIT || !/\.(png|jpe?g|webp)$/i.test(file.name));
    if (invalid) {
      setError(`“${invalid.name}” isn’t a supported image. Choose a PNG, JPEG, or WebP file up to ${sizeLimit}.`);
      return;
    }
    setEntries([...entries, ...files.map(file => ({ key: crypto.randomUUID(), file }))]);
  }

  function move(index: number, to: number) {
    const next = [...entries];
    const [entry] = next.splice(index, 1);
    next.splice(to, 0, entry);
    setEntries(next);
  }

  return <section className="digital-gallery-editor" aria-labelledby={`${id}-heading`}>
    <div className="digital-gallery-editor-heading">
      <h3 id={`${id}-heading`}>Showcase images <span>Optional</span></h3>
      <span className="digital-gallery-count" role="status">{entries.length} of {DIGITAL_GALLERY_LIMIT}</span>
    </div>
    {entries.length > 0 && <ol className="digital-gallery-editor-list">
      {entries.map((entry, index) => <li key={entry.key}>
        <div className="digital-gallery-editor-thumb"><ImagePreview entry={entry} productId={productId} revision={revision} /></div>
        <div className="digital-gallery-editor-actions">
          <span>Image {index + 1}</span>
          <Button type="button" size="icon-sm" variant="ghost" title="Move earlier" aria-label={`Move image ${index + 1} earlier`} disabled={disabled || index === 0} onClick={() => move(index, index - 1)}><ChevronLeft /></Button>
          <Button type="button" size="icon-sm" variant="ghost" title="Move later" aria-label={`Move image ${index + 1} later`} disabled={disabled || index === entries.length - 1} onClick={() => move(index, index + 1)}><ChevronRight /></Button>
          <Button type="button" size="icon-sm" variant="ghost" title="Remove image" aria-label={`Remove image ${index + 1}`} disabled={disabled} onClick={() => {
            setError("");
            setEntries(entries.filter(item => item.key !== entry.key));
          }}><X /></Button>
        </div>
      </li>)}
    </ol>}
    <div className="digital-gallery-drop" data-dragging={dragging && canAdd} data-compact={entries.length > 0} data-disabled={!canAdd}
      onDragEnter={event => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        dragDepth.current += 1;
        if (canAdd) setDragging(true);
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = canAdd ? "copy" : "none";
      }}
      onDrop={event => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        addImages(Array.from(event.dataTransfer.files));
      }}>
      <span className="digital-gallery-drop-icon"><Images size={22} aria-hidden="true" /></span>
      <div className="digital-gallery-drop-copy">
        <strong>{entries.length === DIGITAL_GALLERY_LIMIT ? "Gallery is full" : dragging && canAdd ? "Drop to add images" : "Drop screenshots or product previews here"}</strong>
        <span id={`${id}-help`}>{entries.length === DIGITAL_GALLERY_LIMIT ? "Remove an image to add another." : `PNG, JPEG, or WebP · Up to ${sizeLimit} each`}</span>
      </div>
      {entries.length < DIGITAL_GALLERY_LIMIT && <Button type="button" variant="outline" className="digital-gallery-add" aria-describedby={`${id}-help`} disabled={!canAdd} onClick={() => input.current?.click()}>
        <Plus aria-hidden="true" /> Add images
      </Button>}
      <Input ref={input} className="digital-gallery-file" type="file" accept="image/png,image/jpeg,image/webp" multiple aria-label="Showcase image files" disabled={!canAdd} onChange={event => {
        addImages(Array.from(event.currentTarget.files ?? []));
        event.currentTarget.value = "";
      }} />
    </div>
    {error && <div className="upload-error" role="alert">{error}</div>}
  </section>;
}
