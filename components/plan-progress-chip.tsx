import Link from "next/link";
import type { PlanProgress } from "@/lib/plan-progress";

/** A quiet reminder in the top bar: which plan, which day of it, with a thin progress ring. */
export function PlanProgressChip({ progress }: { progress: PlanProgress }) {
  const { label, day, total, detail, ending } = progress;
  const r = 7, c = 2 * Math.PI * r, used = Math.min(1, day / total);
  return (
    <Link href="/admin/billing" className={`plan-chip${ending ? " is-ending" : ""}`} title={`${label}: day ${day} of ${total}. ${detail}.`}>
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
        <circle cx="9" cy="9" r={r} className="plan-chip-track" />
        <circle cx="9" cy="9" r={r} className="plan-chip-fill" strokeDasharray={`${c * used} ${c}`} transform="rotate(-90 9 9)" />
      </svg>
      <span className="plan-chip-text"><b>{label}</b><span>Day {day} of {total}</span></span>
      <span className="plan-chip-sr">. {detail}.</span>
    </Link>
  );
}
