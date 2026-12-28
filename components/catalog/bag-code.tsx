"use client";
import { useCallback, useEffect, useState } from "react";
import { Tag, X } from "lucide-react";
import type { CartSelection } from "@/lib/cart-types";
import { money } from "./store-cart";

// The bag's own code box, for codes limited to this storefront, a collection or some products. The amount always
// comes from the server (/api/cart/code), and checkout works it out again before anyone pays.

export type AppliedCode = { code: string; label: string; amount: number; endsAt: string | null };
type Saved = { code: string };

/** Remembers the code on this device and prices it again whenever the bag changes. */
export function useBagCode({ storeId, storefrontId, items, scope, enabled, ready }: {
  storeId: string; storefrontId?: string; items: CartSelection[]; scope: string;
  /** This storefront has a code of its own right now. */
  enabled: boolean; ready: boolean;
}) {
  const key = `podstore-code-v1-${scope}`;
  const [code, setCode] = useState<string | null>(null);
  /** The answer, with the bag and code it was given for: an older one is never shown as current. */
  const [answer, setAnswer] = useState<{ for: string; applied: AppliedCode | null; problem: string } | null>(null);
  const keep = useCallback((next: string | null) => {
    setCode(next);
    try { if (next) localStorage.setItem(key, JSON.stringify({ code: next } satisfies Saved)); else localStorage.removeItem(key); } catch {}
  }, [key]);

  // A sale's link, email and pop-up bring the code along (?code=), so nobody has to type it.
  useEffect(() => {
    if (!ready || !enabled) return;
    const frame = requestAnimationFrame(() => {
      const url = new URL(window.location.href), brought = url.searchParams.get("code")?.trim().toUpperCase();
      if (brought && /^[A-Z0-9-]{3,24}$/.test(brought)) {
        url.searchParams.delete("code");
        history.replaceState(history.state, "", url.toString());
        return keep(brought);
      }
      try { const saved = JSON.parse(localStorage.getItem(key) ?? "null") as Saved | null; if (typeof saved?.code === "string") setCode(saved.code); } catch {}
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, enabled, key, keep]);

  const wanted = enabled && code && items.length ? JSON.stringify([code, items]) : "";
  useEffect(() => {
    if (!wanted) return;
    const control = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/cart/code", { method: "POST", signal: control.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ storeId, storefrontId, code, items }) });
        const data = await response.json();
        setAnswer({ for: wanted, applied: response.ok ? data as AppliedCode : null, problem: response.ok ? "" : data.error || "That code couldn't be checked." });
      } catch { if (!control.signal.aborted) setAnswer({ for: wanted, applied: null, problem: "That code couldn't be checked. Please try again." }); }
    }, 200);
    return () => { clearTimeout(timer); control.abort(); };
  }, [wanted, storeId, storefrontId, code, items]);

  const current = answer?.for === wanted ? answer : null;
  return {
    enabled, code, applied: wanted ? current?.applied ?? null : null, problem: wanted ? current?.problem ?? "" : "", checking: !!wanted && !current,
    apply: keep, remove: () => { keep(null); setAnswer(null); },
    /** Asks again after checkout refused the code. */
    recheck: () => setAnswer(null),
  };
}
export type BagCodeState = ReturnType<typeof useBagCode>;

export function BagCodeField({ state, currency, disabled }: { state: BagCodeState; currency: string; disabled: boolean }) {
  const [typed, setTyped] = useState("");
  const { applied, problem, checking, code } = state;
  if (applied)
    return (
      <div className="catalog-code-applied" role="status">
        <span><Tag size={14} aria-hidden="true" /><b>{applied.code}</b> {applied.label}</span>
        <strong>−{money(applied.amount, currency)}</strong>
        <button type="button" className="catalog-icon-button" aria-label={`Remove code ${applied.code}`} disabled={disabled} onClick={state.remove}><X size={16} /></button>
      </div>
    );
  return (
    <form className="catalog-code" onSubmit={(event) => { event.preventDefault(); const next = typed.trim().toUpperCase(); if (next) { state.recheck(); state.apply(next); setTyped(""); } }}>
      <label className="catalog-sr" htmlFor="bag-code">Discount code</label>
      <input id="bag-code" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder={checking && code ? `Checking ${code}…` : "Discount code"} maxLength={30} autoCapitalize="characters" autoCorrect="off" autoComplete="off" spellCheck={false} disabled={disabled} aria-describedby={problem ? "bag-code-problem" : undefined} />
      <button type="submit" disabled={disabled || !typed.trim()}>Apply</button>
      {problem && <p id="bag-code-problem" role="alert">{problem}</p>}
    </form>
  );
}
