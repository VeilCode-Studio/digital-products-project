"use client";
import { useEffect, useState } from "react";

/** Whole days, hours, minutes and seconds left until `end`, or null once it has passed. */
export function timeLeft(end: number, now: number) {
  const ms = end - now;
  if (!(ms > 0)) return null;
  const s = Math.floor(ms / 1000);
  return { days: Math.floor(s / 86_400), hours: Math.floor((s % 86_400) / 3_600), minutes: Math.floor((s % 3_600) / 60), seconds: s % 60 };
}
const pad = (n: number) => String(n).padStart(2, "0");

/**
 * A live countdown to a sale's end, ticking each second. It renders nothing on the server (the clock
 * would differ by the time the page loads) and nothing once the time is up, so an ended sale simply
 * disappears. `onEnd` lets a bar hide itself completely.
 */
export function Countdown({ endsAt, className = "", hideWhenEnded = false, children }: {
  endsAt: string;
  className?: string;
  /** Hide the whole thing, including its label, once the time is up. */
  hideWhenEnded?: boolean;
  children?: React.ReactNode;
}) {
  const end = Date.parse(endsAt);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = requestAnimationFrame(tick);
    const timer = setInterval(tick, 1000);
    return () => { cancelAnimationFrame(first); clearInterval(timer); };
  }, []);
  if (!Number.isFinite(end)) return null;
  const left = now === null ? null : timeLeft(end, now);
  if (now !== null && !left && hideWhenEnded) return null;
  return (
    <span className={`countdown ${className}`} data-ended={now !== null && !left ? "" : undefined}>
      {children}
      {left && (
        <span className="countdown-clock" role="timer" aria-label={`Ends in ${left.days ? `${left.days} days, ` : ""}${left.hours} hours, ${left.minutes} minutes`}>
          {left.days > 0 && <><b>{left.days}</b><small>d</small></>}
          <b>{pad(left.hours)}</b><small>h</small>
          <b>{pad(left.minutes)}</b><small>m</small>
          <b aria-hidden="true">{pad(left.seconds)}</b><small aria-hidden="true">s</small>
        </span>
      )}
    </span>
  );
}
