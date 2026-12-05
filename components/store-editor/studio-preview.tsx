"use client";
import { useEffect, useRef, useState } from "react";
import { Monitor, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { STUDIO_SOURCE, type StudioMessage, type StudioTarget } from "@/components/storefront/studio-bridge";

/** The widths the page is drawn at; the frame is scaled down to fit the space it has. */
const DEVICES = { desktop: { width: 1280, label: "Desktop" }, phone: { width: 390, label: "Phone" } } as const;
type Device = keyof typeof DEVICES;

/**
 * The store editor's live preview, laid out like the storefront studio's (app/admin/site-builder.css):
 * the real store page in a frame, drawn at desktop or phone width and scaled to fit. Clicking the page
 * opens what edits it (components/storefront/studio-bridge.tsx).
 */
export function StudioPreview({ src, title, refresh, focus, onEdit, note }: {
  src: string;
  /** Shown in the browser bar above the page. */
  title: string;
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
  const area = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const onEditRef = useRef(onEdit);
  useEffect(() => { onEditRef.current = onEdit; }, [onEdit]);

  useEffect(() => {
    const element = area.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setSpace({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // A new page (another address) says when it's ready again.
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
  const scale = space.width ? Math.min(1, space.width / width) : 1;

  return (
    <section className="builder-preview" aria-label="Live store preview">
      <div className="builder-preview-bar">
        <span>
          <i />
          Live preview<small>Click anything to edit it</small>
        </span>
        <div>
          {(Object.keys(DEVICES) as Device[]).map((key) => (
            <Button key={key} variant="ghost" size="icon" aria-label={`${DEVICES[key].label} preview`} aria-pressed={device === key} onClick={() => setDevice(key)}>
              {key === "desktop" ? <Monitor size={17} /> : <Smartphone size={17} />}
            </Button>
          ))}
        </div>
      </div>
      <div className={`builder-preview-stage ss-frame-stage ${device === "phone" ? "is-phone" : ""}`}>
        <div className="builder-preview-browser">
          <i />
          <i />
          <i />
          <span>{title}</span>
        </div>
        <div ref={area} className="ss-frame-area">
          {space.width > 0 && (
            <iframe
              ref={frame}
              src={src}
              title={`Store preview at ${DEVICES[device].label.toLowerCase()} size`}
              style={{ width, height: space.height / scale, transform: `scale(${scale})` }}
            />
          )}
        </div>
      </div>
      <p className="builder-preview-caption" aria-live="polite">{note}</p>
    </section>
  );
}
