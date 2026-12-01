"use client";
import { useEffect, useRef, type CSSProperties } from "react";

/**
 * The oversized store name in the footer, always on one line inside it. CSS sizes it from the number of
 * letters; once the font is in, it is measured and shrunk further if wide letters still stick out.
 */
export function Wordmark({ name }: { name: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const line = ref.current;
    const text = line?.firstElementChild as HTMLElement | null | undefined;
    if (!line || !text) return;
    const fit = () => {
      line.style.fontSize = "";
      const room = line.clientWidth, width = text.offsetWidth;
      if (width > room && room > 0)
        line.style.fontSize = `${(parseFloat(getComputedStyle(line).fontSize) * room) / width}px`;
    };
    const observer = new ResizeObserver(fit);
    observer.observe(line);
    void document.fonts.ready.then(fit);
    return () => observer.disconnect();
  }, [name]);
  return (
    <div className="vc-wordmark-box" aria-hidden="true">
      <p className="vc-wordmark" ref={ref} style={{ "--letters": Math.max(name.length, 1) } as CSSProperties}>
        <span>{name}</span>
      </p>
    </div>
  );
}
