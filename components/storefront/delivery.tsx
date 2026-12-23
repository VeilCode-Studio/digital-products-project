"use client";
import { useCallback, useEffect, useId, useState, useSyncExternalStore } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { COUNTRY_NAMES, isShipCountry, type DeliveryOptions, type ShipCountry } from "@/lib/shipping-countries";
import type { CartSelection } from "@/lib/cart-types";
import "./delivery.css";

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

/** The country the server worked out for a shopper who hasn't chosen one, so the rest of the page agrees with it. */
const detected = new Map<string, ShipCountry>();

/** The country this shopper's order would go to, for text that depends on it. The US until known otherwise. */
export function useShipTo(storeId: string, options: DeliveryOptions): ShipCountry {
  const country = useSyncExternalStore(subscribe, () => {
    const saved = read(storeId);
    return saved && options.countries.includes(saved) ? saved : detected.get(storeId) ?? "US";
  }, () => "US" as const);
  return options.countries.includes(country) ? country : "US";
}

/** Shows `children`, or what `versions` holds for the shopper's country (null shows nothing). */
export function ByCountry({ storeId, options, versions, children }: {
  storeId: string; options: DeliveryOptions; versions: Partial<Record<ShipCountry, React.ReactNode>>; children: React.ReactNode;
}) {
  const country = useShipTo(storeId, options);
  return country in versions ? versions[country] : children;
}

/** Business days from ordering to arrival; null when the supplier gave no transit time. */
export type Quote = { amount: number; minDays: number | null; maxDays: number | null };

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
        if (country && detected.get(storeId) !== country) {
          detected.set(storeId, country);
          window.dispatchEvent(new Event(EVENT));
        }
        setResult(response.ok
          ? { request, country, quote: body.quote ?? null, error: "" }
          : { request, country, quote: null, error: body.error || "We couldn't price delivery just now." });
      } catch {
        if (!abort.signal.aborted) setResult({ request, country: null, quote: null, error: "We couldn't price delivery just now." });
      }
    }, 250);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [request, attempt, storeId]);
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
  const label = useId();
  // The list opens inside the bag's dialog (a modal dialog covers anything outside it), or inside the
  // product page's root, where its colours are set.
  const [host, setHost] = useState<HTMLElement | null>(null);
  const place = useCallback((node: HTMLDivElement | null) => setHost(node?.closest<HTMLElement>("dialog, .st") ?? null), []);
  if (delivery.countries.length < 2) return null;
  return (
    <div className="ship-to" ref={place}>
      <span className="ship-to-label" id={label}>Deliver to</span>
      <Select modal={false} value={delivery.country} onValueChange={(code) => { if (code) delivery.choose(code); }}>
        <SelectTrigger className="ship-to-trigger" aria-labelledby={label}>
          <SelectValue>{(code: ShipCountry | null) => (code ? COUNTRY_NAMES[code] : "Choose a country")}</SelectValue>
        </SelectTrigger>
        <SelectContent className="ship-to-list" container={host ?? undefined} alignItemWithTrigger={false} align="end" sideOffset={6}>
          {delivery.countries.map((code) => <SelectItem key={code} value={code} className="ship-to-item">{COUNTRY_NAMES[code]}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}
