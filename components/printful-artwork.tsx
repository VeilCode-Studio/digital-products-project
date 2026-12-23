"use client";
/* eslint-disable @next/next/no-img-element -- artwork previews are local files or storage URLs, placed by CSS on the print area. */
import { useEffect, useId, useRef, useState, type DragEvent } from "react";
import { Check, Copy, ImagePlus, RefreshCw, Trash2, TriangleAlert, Upload, X } from "lucide-react";
import { artworkProblem, fileSizeLabel, positionFor, printDpi, printQuality, type PrintArea } from "@/lib/printful-shared";

/** Artwork on one print area. `preview` is the local copy of the file, shown until the page is left. */
export type Art = { url: string; preview: string; name: string; bytes: number; width: number; height: number; scale: number; offset: number };
export type UploadTarget = { signedUrl: string; contentType: string; url: string };

class Cancelled extends Error {}

function put(target: UploadTarget, file: File, onProgress: (percent: number) => void, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) { reject(new Cancelled()); return; }
    const request = new XMLHttpRequest();
    request.open("PUT", target.signedUrl);
    request.setRequestHeader("Content-Type", target.contentType);
    request.setRequestHeader("x-upsert", "false");
    request.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100)); };
    request.onload = () => request.status >= 200 && request.status < 300 ? resolve() : reject(new Error("The upload failed. Please try again."));
    request.onerror = () => reject(new Error("The upload stopped. Check your connection and try again."));
    request.onabort = () => reject(new Cancelled());
    signal.addEventListener("abort", () => request.abort(), { once: true });
    request.send(file);
  });
}

function measure(url: string) {
  return new Promise<{ width: number; height: number }>((resolve, reject) => {
    const image = new Image();
    image.onload = () => image.naturalWidth && image.naturalHeight ? resolve({ width: image.naturalWidth, height: image.naturalHeight }) : reject(new Error("That image couldn't be read. Try saving it again as a PNG."));
    image.onerror = () => reject(new Error("That image couldn't be read. Try saving it again as a PNG."));
    image.src = url;
  });
}

const hasFiles = (event: globalThis.DragEvent | DragEvent) => Boolean(event.dataTransfer?.types.includes("Files"));

/**
 * The artwork for one print area: drop or choose a file, watch it upload, then size and place it.
 * Render it with `key={area.placement}` so each area starts fresh. `onUploading` lets the designer hold the
 * area and technique choices still while a file is on its way.
 */
export function PrintfulArtwork({ area, art, others, getTarget, onChange, onUploading }: {
  area: PrintArea;
  art: Art | undefined;
  /** Artwork already on this product's other print areas, offered for reuse. */
  others: { name: string; art: Art }[];
  getTarget: (type: string) => Promise<UploadTarget>;
  onChange: (art: Art | null) => void;
  onUploading: (busy: boolean) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const [upload, setUpload] = useState<{ name: string; bytes: number; preview: string; percent: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const areaName = area.name.toLowerCase();
  // Shirts and other tall areas start near the chest; wide ones, like a mug, start in the middle.
  const startOffset = area.width >= area.height ? 0.5 : 0.1;

  // A file dropped just beside the box would open in the tab and lose the design in progress.
  useEffect(() => {
    const guard = (event: globalThis.DragEvent) => { if (hasFiles(event)) event.preventDefault(); };
    window.addEventListener("dragover", guard);
    window.addEventListener("drop", guard);
    return () => { window.removeEventListener("dragover", guard); window.removeEventListener("drop", guard); abort.current?.abort(); };
  }, []);

  async function take(files: FileList | null | undefined) {
    const file = files?.[0];
    if (!file || upload) return;
    const problem = files.length > 1 ? "Add one file at a time for each print area." : artworkProblem(file);
    if (problem) { setError(problem); return; }
    setError("");
    const controller = new AbortController();
    abort.current = controller;
    const preview = URL.createObjectURL(file);
    setUpload({ name: file.name, bytes: file.size, preview, percent: 0 });
    onUploading(true);
    try {
      const size = await measure(preview);
      const target = await getTarget(file.type);
      await put(target, file, (percent) => setUpload((u) => u && { ...u, percent }), controller.signal);
      onChange({ url: target.url, preview, name: file.name, bytes: file.size, ...size, scale: art?.scale ?? 0.8, offset: art?.offset ?? startOffset });
    } catch (cause) {
      URL.revokeObjectURL(preview);
      if (!(cause instanceof Cancelled)) setError(cause instanceof Error ? cause.message : "The upload failed. Please try again.");
    } finally {
      abort.current = null;
      setUpload(null);
      onUploading(false);
    }
  }

  const drop = {
    onDragEnter: (event: DragEvent) => { if (hasFiles(event)) { event.preventDefault(); setDragging(true); } },
    onDragOver: (event: DragEvent) => { if (hasFiles(event)) { event.preventDefault(); event.dataTransfer.dropEffect = upload ? "none" : "copy"; } },
    onDragLeave: (event: DragEvent) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); },
    onDrop: (event: DragEvent) => { if (hasFiles(event)) { event.preventDefault(); setDragging(false); void take(event.dataTransfer.files); } },
  };
  const picker = (
    <input ref={input} id={id} className="pf-file" type="file" accept="image/png,image/jpeg" disabled={Boolean(upload)}
      aria-label={`${art ? "Replace the" : "Choose"} artwork for ${areaName}`} aria-describedby={error ? `${id}-error` : undefined}
      onChange={(event) => { const field = event.currentTarget; void take(field.files); field.value = ""; }} />
  );
  const problem = error && <p id={`${id}-error`} className="pf-upload-error" role="alert"><TriangleAlert size={15} aria-hidden="true" /> {error}</p>;
  const ratio = area.width / area.height;

  if (!art && !upload) return (
    <div className="pf-upload">
      <label htmlFor={id} className={`pf-drop${dragging ? " is-over" : ""}${error ? " has-error" : ""}`} {...drop}>
        {picker}
        {/* The tile has the print area's own proportions. */}
        <span className="pf-drop-tile" style={{ aspectRatio: String(ratio), width: `${Math.round(Math.min(132, 84 * ratio))}px` }}><ImagePlus size={22} aria-hidden="true" /></span>
        <strong>{dragging ? "Drop it to upload" : "Drag your artwork here"}</strong>
        <span className="pf-drop-text">A PNG with a transparent background prints best.</span>
        <span className="pf-drop-button"><Upload size={15} aria-hidden="true" /> Choose a file</span>
        <span className="pf-drop-facts"><span>PNG or JPG, up to 25 MB</span><span>{area.width}″ × {area.height}″ print area</span><span>{Math.round(area.width * 150)} × {Math.round(area.height * 150)} px or larger</span></span>
      </label>
      {problem}
      {others.length > 0 && (
        <div className="pf-reuse"><span>Or reuse</span>{others.map((other) => (
          <button key={other.name} type="button" className="pf-reuse-item" onClick={() => { setError(""); onChange({ ...other.art, scale: 0.8, offset: startOffset }); }}>
            <img src={other.art.preview} alt="" /><Copy size={13} aria-hidden="true" /> {other.name} artwork
          </button>
        ))}</div>
      )}
    </div>
  );

  const shown = upload ?? art!;
  const pos = art && !upload ? positionFor(area, art.scale, art.offset, art.height / art.width) : null;
  const dpi = art && pos ? printDpi(art.width, pos) : 0;
  const quality = printQuality(dpi);
  const pct = (part: number, whole: number) => `${(part / whole) * 100}%`;
  const place = (patch: Partial<Art>) => { if (art) onChange({ ...art, ...patch }); };
  // Sizes past this one change nothing: the artwork already touches the top and bottom of the area.
  const largest = art ? Math.min(1, area.height / ((art.height / art.width) * area.width)) : 1;
  const free = pos ? area.height - pos.height > 0.01 : false;

  return (
    <div className="pf-upload">
      <div className="pf-art">
        <div className={`pf-stage${dragging ? " is-over" : ""}`} {...drop}>
          <div className="pf-canvas" style={{ aspectRatio: String(ratio), width: `min(100%, ${Math.round(400 * ratio)}px)` }}>
            {pos ? <img src={art!.preview} alt={`Your artwork on the ${areaName}`} style={{ left: pct(pos.left, area.width), top: pct(pos.top, area.height), width: pct(pos.width, area.width) }} />
              : <img className="is-uploading" src={shown.preview} alt="" />}
          </div>
          <small>{dragging ? "Drop it to replace this artwork" : `${area.name} · ${area.width}″ × ${area.height}″`}</small>
        </div>
        <div className="pf-art-controls">
          <div className="pf-filecard">
            <img src={shown.preview} alt="" />
            <div>
              <strong title={shown.name}>{shown.name}</strong>
              <span>{upload ? `${fileSizeLabel(shown.bytes)} · ${upload.percent < 100 ? `${upload.percent}% uploaded` : "Finishing…"}` : `${art!.width} × ${art!.height} px · ${fileSizeLabel(shown.bytes)}`}</span>
            </div>
            {upload ? <button type="button" className="pf-icon-button" aria-label="Cancel the upload" title="Cancel" onClick={() => abort.current?.abort()}><X size={16} aria-hidden="true" /></button>
              : <span className="pf-file-ok"><Check size={14} aria-label="Uploaded" /></span>}
            {upload && <div className="pf-progress" role="progressbar" aria-label="Upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={upload.percent}><i style={{ width: `${upload.percent}%` }} /></div>}
          </div>
          {problem}
          {art && pos && !upload && (
            <>
              <p className={`pf-quality is-${quality}`}>
                {quality === "low" ? <TriangleAlert size={16} aria-hidden="true" /> : <Check size={16} aria-hidden="true" />}
                <span><strong>{quality === "low" ? "May print blurry" : quality === "good" ? "Good print quality" : "Excellent print quality"}</strong>
                  {quality === "low" ? `${dpi} dpi at this size. Make it smaller or use a larger file.` : `${dpi} dpi at this size, ${pos.width.toFixed(1)}″ × ${pos.height.toFixed(1)}″`}</span>
              </p>
              <div className="pf-place">
                <label className="pf-range"><span>Size</span><input type="range" min={Math.min(100, Math.ceil(10 / largest))} max={100} value={Math.round((Math.min(art.scale, largest) / largest) * 100)} onChange={(event) => place({ scale: Math.max(0.1, (Number(event.target.value) / 100) * largest) })} /><b>{Math.round((pos.width / area.width) * 100)}%</b></label>
                <div className="pf-position"><span id={`${id}-position`}>Position</span>
                  <div role="group" aria-labelledby={`${id}-position`}>{([["Top", 0], ["Middle", 0.5], ["Bottom", 1]] as const).map(([label, offset]) => (
                    <button key={label} type="button" disabled={!free} aria-pressed={free && Math.abs(art.offset - offset) < 0.01} onClick={() => place({ offset })}>{label}</button>
                  ))}</div>
                </div>
                <label className="pf-range"><span>Fine-tune</span><input type="range" min={0} max={100} disabled={!free} aria-label="Distance from the top" value={Math.round(art.offset * 100)} onChange={(event) => place({ offset: Number(event.target.value) / 100 })} /><b>{pos.top.toFixed(1)}″</b></label>
              </div>
              <div className="pf-art-actions">
                {picker}
                <button type="button" className="action-btn is-neutral" onClick={() => input.current?.click()}><RefreshCw size={15} aria-hidden="true" /> Replace</button>
                <button type="button" className="action-btn is-danger" onClick={() => { setError(""); onChange(null); }}><Trash2 size={15} aria-hidden="true" /> Remove</button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
