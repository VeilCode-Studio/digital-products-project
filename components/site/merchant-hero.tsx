"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";

/** The full-bleed montage behind the homepage headline. Only clips that are on screen are played. */
export function MerchantHero({ clips }: { clips: string[] }) {
  const root = useRef<HTMLDivElement>(null),
    playingRef = useRef(false),
    [playing, setPlaying] = useState(false);

  // A clip hidden by the narrow layout has no box, so it is never downloaded just to play unseen.
  const run = useCallback((on: boolean) => {
    for (const video of root.current?.querySelectorAll("video") ?? []) {
      if (on && video.offsetParent) void video.play().catch(() => setPlaying(false));
      else video.pause();
    }
  }, []);
  const choose = useCallback(
    (on: boolean) => {
      playingRef.current = on;
      setPlaying(on);
      run(on);
    },
    [run],
  );

  useEffect(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)"),
      narrow = matchMedia("(max-width: 800px)");
    const preference = () => choose(!reduced.matches);
    const resume = () => run(playingRef.current && !document.hidden);
    preference();
    reduced.addEventListener("change", preference);
    narrow.addEventListener("change", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      reduced.removeEventListener("change", preference);
      narrow.removeEventListener("change", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [choose, run]);

  return (
    <div className="ph-film" ref={root}>
      <div className="ph-film-reel" aria-hidden="true">
        {clips.map((src, i) => (
          <video
            key={src}
            poster={`/videos/hero-${i}.jpg`}
            src={src}
            muted
            playsInline
            loop
            preload={i === 0 ? "auto" : "none"}
          />
        ))}
      </div>
      <Button
        variant="outline"
        className="ph-film-toggle"
        onClick={() => choose(!playing)}
        aria-label={playing ? "Pause background videos" : "Play background videos"}
      >
        {playing ? <Pause size={15} /> : <Play size={15} />}
      </Button>
    </div>
  );
}
