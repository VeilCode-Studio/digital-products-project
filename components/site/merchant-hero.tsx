"use client";
import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
export function MerchantHero({ clips }: { clips: string[] }) {
  const root = useRef<HTMLDivElement>(null),
    [playing, setPlaying] = useState(false);
  useEffect(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)"),
      videos = Array.from(root.current?.querySelectorAll("video") ?? []);
    const apply = () => {
      setPlaying(!reduced.matches);
      for (const v of videos) {
        if (reduced.matches) v.pause();
        else void v.play().catch(() => setPlaying(false));
      }
    };
    apply();
    reduced.addEventListener("change", apply);
    const visibility = () => {
      for (const v of videos) {
        if (document.hidden) {
          v.dataset.resume = String(!v.paused);
          v.pause();
        } else if (!reduced.matches && v.dataset.resume === "true")
          void v.play().catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      reduced.removeEventListener("change", apply);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  function toggle() {
    for (const v of root.current?.querySelectorAll("video") ?? []) {
      if (playing) v.pause();
      else void v.play().catch(() => {});
    }
    setPlaying(!playing);
  }
  return (
    <div className="merchant-film" ref={root}>
      <div className="merchant-film-reel">
        {clips.map((src, i) => (
          <div className="merchant-film-panel" key={src}>
            <video
              poster={`/videos/hero-${i}.jpg`}
              src={src}
              muted
              playsInline
              loop
              preload={i === 0 ? "auto" : "metadata"}
              aria-label={
                [
                  "Making and packing a product",
                  "Building a brand together",
                  "Making space for independent work",
                ][i]
              }
            />
            <span>
              {
                [
                  "Make it yours.",
                  "Bring it together.",
                  "Build your next chapter.",
                ][i]
              }
            </span>
          </div>
        ))}
      </div>
      <div className="merchant-film-footer">
        <span>From an idea. To something of your own.</span>
        <Button
          variant="outline"
          onClick={toggle}
          aria-label={playing ? "Pause hero videos" : "Play hero videos"}
        >
          {playing ? <Pause size={16} /> : <Play size={16} />}
        </Button>
      </div>
    </div>
  );
}
