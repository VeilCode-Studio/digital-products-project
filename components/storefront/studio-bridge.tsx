"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Runs inside the store editor's preview frame (a store page opened with ?studio=1). Clicking any part of
 * the page asks the editor to open what edits it; the editor asks the page to refresh when the draft
 * changes, which keeps the scroll position and the shopper's choices instead of reloading.
 *
 * Messages carry no data beyond a target name, and both sides only accept them from the same origin.
 */

export const STUDIO_SOURCE = "podstore-studio";
/** What the editor can open: a page section, or one of its other tabs. */
export type StudioTarget = `section:${string}` | "product" | "media" | "brand" | "shipping" | "policies";
export type StudioMessage =
  | { source: typeof STUDIO_SOURCE; type: "ready" }
  | { source: typeof STUDIO_SOURCE; type: "edit"; target: StudioTarget }
  | { source: typeof STUDIO_SOURCE; type: "refresh" }
  | { source: typeof STUDIO_SOURCE; type: "focus"; target: StudioTarget };

const TARGET_LABELS: Record<string, string> = {
  product: "Name, price and options",
  media: "Photos and videos",
  brand: "Brand",
  shipping: "Shipping",
  policies: "Policies",
};
/** Controls a shopper uses: they keep working in the preview, so the owner can try the page. */
const LIVE = "button, input, select, textarea, label, summary, [role='tab'], [role='radio'], [role='dialog'] *";
/** Buttons that would leave the page (checkout); in the studio they open the product's prices instead. */
const LEAVES = ".st-buy, .st-cart-checkout, .st-sticky-bar .st-button";

/** The element a click or hover is about, and what edits it. */
function resolve(node: EventTarget | null, sections: Map<string, string>): { element: HTMLElement; target: StudioTarget } | null {
  if (!(node instanceof Element)) return null;
  const marked = node.closest<HTMLElement>("[data-edit]");
  if (marked?.dataset.edit) {
    const value = marked.dataset.edit;
    if (value.startsWith("type:")) {
      const id = [...sections].find(([, type]) => type === value.slice(5))?.[0];
      return id ? { element: marked, target: `section:${id}` } : null;
    }
    return { element: marked, target: value as StudioTarget };
  }
  const section = node.closest<HTMLElement>("main#top > [id]");
  if (section && sections.has(section.id)) return { element: section, target: `section:${section.id}` };
  return null;
}

export function StudioBridge({ sections }: { sections: { id: string; type: string; label: string }[] }) {
  const router = useRouter();
  const [box, setBox] = useState<{ top: number; left: number; width: number; height: number; label: string } | null>(null);
  const [flash, setFlash] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const types = useRef(new Map<string, string>());
  const labels = useRef(new Map<string, string>());
  useEffect(() => {
    types.current = new Map(sections.map((section) => [section.id, section.type]));
    labels.current = new Map(sections.map((section) => [section.id, section.label]));
  }, [sections]);

  useEffect(() => {
    if (window.parent === window) return;
    const post = (message: StudioMessage) => window.parent.postMessage(message, window.location.origin);
    const labelFor = (target: StudioTarget) => target.startsWith("section:") ? labels.current.get(target.slice(8)) ?? "Section" : TARGET_LABELS[target] ?? "Edit";
    const rect = (element: HTMLElement) => {
      const area = element.getBoundingClientRect();
      return { top: area.top + window.scrollY, left: area.left + window.scrollX, width: area.width, height: area.height };
    };

    const onClick = (event: MouseEvent) => {
      const node = event.target as Element | null;
      const link = node?.closest?.("a");
      const leaves = node?.closest?.(LEAVES);
      // In-page links (the header's section links) still scroll; nothing navigates away.
      if (link && !leaves) {
        const href = link.getAttribute("href") ?? "";
        if (href.startsWith("#")) return;
        event.preventDefault();
      }
      if (!leaves && !link && node?.closest?.(LIVE)) return;
      const found = resolve(event.target, types.current);
      event.preventDefault();
      event.stopPropagation();
      if (found) post({ source: STUDIO_SOURCE, type: "edit", target: leaves ? "product" : found.target });
    };
    const onMove = (event: MouseEvent) => {
      const found = resolve(event.target, types.current);
      const next = found ? { ...rect(found.element), label: labelFor(found.target) } : null;
      // Only re-render when the outline actually moves.
      setBox((current) => current && next && current.label === next.label && current.top === next.top && current.left === next.left
        && current.width === next.width && current.height === next.height ? current : next);
    };
    const onLeave = () => setBox(null);
    const onMessage = (event: MessageEvent<StudioMessage>) => {
      if (event.source !== window.parent || event.origin !== window.location.origin || event.data?.source !== STUDIO_SOURCE) return;
      if (event.data.type === "refresh") router.refresh();
      if (event.data.type === "focus") {
        const target = event.data.target;
        const element = target.startsWith("section:")
          ? document.getElementById(target.slice(8)) ?? (types.current.get(target.slice(8)) === "hero" ? document.querySelector<HTMLElement>(".st-hero") : null)
          : document.querySelector<HTMLElement>(`[data-edit="${target}"]`);
        if (!element) return;
        // Scrolls this page only: scrollIntoView would also scroll the editor around the frame.
        window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY - 8, behavior: "smooth" });
        setFlash(rect(element));
        window.setTimeout(() => setFlash(null), 1400);
      }
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("mousemove", onMove, { passive: true });
    document.documentElement.addEventListener("mouseleave", onLeave);
    window.addEventListener("message", onMessage);
    post({ source: STUDIO_SOURCE, type: "ready" });
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("mousemove", onMove);
      document.documentElement.removeEventListener("mouseleave", onLeave);
      window.removeEventListener("message", onMessage);
    };
  }, [router]);

  return <>
    {box && <div className="st-studio-box" style={{ top: box.top, left: box.left, width: box.width, height: box.height }} aria-hidden>
      <span>{box.label} · click to edit</span>
    </div>}
    {flash && <div className="st-studio-box is-flash" style={flash} aria-hidden />}
  </>;
}
