"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";

/** The full-bleed montage behind the homepage headline. Only clips that are on screen are played. */
export function MerchantHero({
  clips,
}: {
  clips: { src: string; poster: string }[];
}) {
  const root = useRef<HTMLDivElement>(null),
    playingRef = useRef(false),
    [playing, setPlaying] = useState(false);

  // The posters are the first paint. A clip is only given its source when it is about to play, and one
  // hidden by the narrow layout has no box, so it is never downloaded just to play unseen.
  const run = useCallback((on: boolean) => {
    for (const video of root.current?.querySelectorAll("video") ?? []) {
      if (on && video.offsetParent) {
        if (!video.getAttribute("src")) video.src = video.dataset.src ?? "";
        void video.play().catch(() => setPlaying(false));
      } else video.pause();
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
    // Visitors saving data or on a 2G connection keep the posters; the play button still works.
    const link = (
      navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string };
      }
    ).connection;
    const light = !!link && (!!link.saveData || /2g/.test(link.effectiveType ?? ""));
    const preference = () => choose(!reduced.matches && !light);
    const resume = () => run(playingRef.current && !document.hidden);
    // Wait for the page itself, so video never competes with text, styles and images.
    if (document.readyState === "complete") preference();
    else window.addEventListener("load", preference, { once: true });
    reduced.addEventListener("change", preference);
    narrow.addEventListener("change", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.removeEventListener("load", preference);
      reduced.removeEventListener("change", preference);
      narrow.removeEventListener("change", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [choose, run]);

  return (
    <div className="ph-film" ref={root}>
      <div className="ph-film-reel" aria-hidden="true">
        {clips.map((clip) => (
          <video
            key={clip.src}
            data-src={clip.src}
            poster={clip.poster}
            muted
            playsInline
            loop
            preload="none"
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
