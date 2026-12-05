"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Monitor, RefreshCw, Smartphone } from "lucide-react";
import { STUDIO_SOURCE, type StudioMessage, type StudioTarget } from "@/components/storefront/studio-bridge";

/** The widths the page is drawn at; the frame is scaled down to fit the space it has. */
const DEVICES = { desktop: { width: 1280, label: "Desktop" }, phone: { width: 390, label: "Phone" } } as const;
type Device = keyof typeof DEVICES;

/**
 * The store editor's live preview: the real store page in a frame, drawn at desktop or phone width and
 * scaled to fit. Clicking the page opens what edits it (components/storefront/studio-bridge.tsx).
 */
export function StudioPreview({ src, openHref, refresh, focus, onEdit, note }: {
  src: string;
  /** The same page in a new tab. */
  openHref: string;
  /** Changes whenever the page should redraw with the latest draft. */
  refresh: number;
  /** Scrolls the page to what the owner just opened in the editor. */
  focus: { target: StudioTarget; at: number } | null;
  onEdit: (target: StudioTarget) => void;
  note: React.ReactNode;
}) {
  const [device, setDevice] = useState<Device>("desktop");
  const [ready, setReady] = useState(false);
  const [space, setSpace] = useState({ width: 0, height: 0 });
  const [reloads, setReloads] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const onEditRef = useRef(onEdit);
  useEffect(() => { onEditRef.current = onEdit; }, [onEdit]);

  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setSpace({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // A new page (another address, or a reload) says when it's ready again.
  const [loaded, setLoaded] = useState(src);
  if (loaded !== src) { setLoaded(src); setReady(false); }

  const send = (message: StudioMessage) => frame.current?.contentWindow?.postMessage(message, window.location.origin);

  useEffect(() => {
    const onMessage = (event: MessageEvent<StudioMessage>) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== window.location.origin || event.data?.source !== STUDIO_SOURCE) return;
      if (event.data.type === "ready") setReady(true);
      if (event.data.type === "edit") onEditRef.current(event.data.target);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // A new draft redraws the page in place, keeping its scroll position.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    send({ source: STUDIO_SOURCE, type: "refresh" });
  }, [refresh]);
  useEffect(() => {
    if (focus && ready) send({ source: STUDIO_SOURCE, type: "focus", target: focus.target });
  }, [focus, ready]);

  const { width } = DEVICES[device];
  const scale = space.width ? Math.min(1, (space.width - (device === "phone" ? 28 : 0)) / width) : 1;
  const height = device === "phone" ? Math.min(844, space.height / scale - 28) : space.height / scale;

  return (
    <section className="ss-preview" aria-label="Live store preview">
      <div className="ss-preview-bar">
        <span className="ss-preview-live"><i aria-hidden />Live preview<small>Click anything to edit it</small></span>
        <div className="ss-preview-tools">
          <div className="ss-devices" role="group" aria-label="Preview size">
            {(Object.keys(DEVICES) as Device[]).map((key) => (
              <button key={key} type="button" aria-pressed={device === key} aria-label={`${DEVICES[key].label} preview`} title={`${DEVICES[key].label} preview`} onClick={() => setDevice(key)}>
                {key === "desktop" ? <Monitor size={16} aria-hidden /> : <Smartphone size={16} aria-hidden />}
              </button>
            ))}
          </div>
          <button type="button" className="se-icon-button" aria-label="Reload preview" title="Reload preview" onClick={() => { setReady(false); setReloads((count) => count + 1); }}>
            <RefreshCw size={14} aria-hidden />
          </button>
          <a className="se-icon-button" href={openHref} target="_blank" rel="noopener noreferrer" aria-label="Open the preview in a new tab" title="Open in a new tab">
            <ArrowUpRight size={15} aria-hidden />
          </a>
        </div>
      </div>
      <div ref={stage} className={`ss-stage is-${device}`}>
        {space.width > 0 && (
          <div className="ss-device" style={{ width: width * scale, height: height * scale }}>
            <iframe
              key={`${src}#${reloads}`}
              ref={frame}
              src={src}
              title={`Store preview at ${DEVICES[device].label.toLowerCase()} size`}
              style={{ width, height, transform: `scale(${scale})` }}
            />
          </div>
        )}
      </div>
      <p className="ss-preview-note" aria-live="polite">{note}</p>
    </section>
  );
}
