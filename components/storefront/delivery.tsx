"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { COUNTRY_NAMES, isShipCountry, type DeliveryOptions, type ShipCountry } from "@/lib/shipping-countries";
import type { CartSelection } from "@/lib/cart-types";

// Where the shopper wants their order, and what delivering it there costs. The choice is remembered in
// this browser and shared by the bag and the product page.

const EVENT = "podstore:ship-to";
const keyFor = (storeId: string) => `podstore-ship-to-${storeId}`;

function subscribe(changed: () => void) {
  window.addEventListener(EVENT, changed);
  window.addEventListener("storage", changed);
  return () => {
    window.removeEventListener(EVENT, changed);
    window.removeEventListener("storage", changed);
  };
}
function read(storeId: string): ShipCountry | null {
  try {
    const value = localStorage.getItem(keyFor(storeId));
    return isShipCountry(value) ? value : null;
  } catch {
    return null;
  }
}

export type Quote = { amount: number; minDays: number; maxDays: number };

/** `items` empty, or a store whose delivery needs no quote, leaves this switched off. */
export function useDelivery({ storeId, storefrontId, options, items }: {
  storeId: string; storefrontId?: string; options: DeliveryOptions; items: CartSelection[];
}) {
  const saved = useSyncExternalStore(subscribe, () => read(storeId), () => null);
  const wanted = saved && options.countries.includes(saved) ? saved : null;
  const active = options.quoted && !!storeId && items.length > 0;
  const request = active ? JSON.stringify({ storeId, storefrontId, items, country: wanted }) : "";
  const [result, setResult] = useState<{ request: string; country: ShipCountry | null; quote: Quote | null; error: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!request) return;
    const abort = new AbortController();
    // Quantity buttons are often pressed several times in a row.
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/cart/shipping", { method: "POST", headers: { "Content-Type": "application/json" }, body: request, signal: abort.signal });
        const body = await response.json().catch(() => ({}));
        const country = isShipCountry(body.country) ? body.country : null;
        setResult(response.ok
          ? { request, country, quote: body.quote ?? null, error: "" }
          : { request, country, quote: null, error: body.error || "We couldn't price delivery just now." });
      } catch {
        if (!abort.signal.aborted) setResult({ request, country: null, quote: null, error: "We couldn't price delivery just now." });
      }
    }, 250);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [request, attempt]);
  const current = result?.request === request ? result : null;
  const country = wanted ?? result?.country ?? null;
  return {
    active,
    countries: options.countries,
    country,
    quote: current?.quote ?? null,
    error: current?.error ?? "",
    loading: active && !current,
    choose(code: string) {
      if (!isShipCountry(code)) return;
      try { localStorage.setItem(keyFor(storeId), code); } catch {}
      window.dispatchEvent(new Event(EVENT));
    },
    retry() {
      setResult(null);
      setAttempt((value) => value + 1);
    },
  };
}
export type Delivery = ReturnType<typeof useDelivery>;

export function ShipToSelect({ delivery }: { delivery: Delivery }) {
  if (delivery.countries.length < 2) return null;
  return (
    <label className="ship-to">
      <span>Deliver to</span>
      <select value={delivery.country ?? ""} onChange={(event) => delivery.choose(event.target.value)}>
        {!delivery.country && <option value="" disabled>Choose a country</option>}
        {delivery.countries.map((code) => <option key={code} value={code}>{COUNTRY_NAMES[code]}</option>)}
      </select>
    </label>
  );
}
