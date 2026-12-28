"use client";
import { ArrowUpRight, Check } from "lucide-react";
import type { DomainEffect } from "@/lib/domain-types";

export type EffectsState = { id: string; hostname: string; list: DomainEffect[] } | { id: string; error: string } | null;

/** What changing a store's address touches: what PodStore carries over by itself, and what the merchant finishes afterwards. */
export function DomainEffects({ state, onRetry }: { state: EffectsState; onRetry: () => void }) {
  if (!state) return <div className="dm-effects is-loading" role="status"><span className="sl-sr">Looking up what this affects…</span><i /><i /><i /></div>;
  if ("error" in state) return <p className="es-callout is-warning" role="alert"><span>{state.error} <button type="button" className="dm-retry" onClick={onRetry}>Try again</button></span></p>;
  const part = (after: boolean) => state.list.filter((effect) => !!effect.after === after);
  const group = (title: string, effects: DomainEffect[], after: boolean) => effects.length > 0 && (
    <section>
      <h4>{title}</h4>
      <ul>{effects.map((effect) => <li key={effect.key} className={after ? "is-after" : undefined}><span aria-hidden="true">{after ? <ArrowUpRight size={13} strokeWidth={2.5} /> : <Check size={12} strokeWidth={3} />}</span><p><strong>{effect.title}</strong>{effect.detail}</p></li>)}</ul>
    </section>
  );
  return <div className="dm-effects">{group("What changes", part(false), false)}{group("For you to finish afterwards", part(true), true)}</div>;
}
