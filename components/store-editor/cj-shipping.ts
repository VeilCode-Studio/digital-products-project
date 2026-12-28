"use client";
import { useEffect, useState } from "react";
import type { CjShippingQuote, CjShippingQuotes, CjVariant } from "@/lib/cj-options";
import type { ShipCountry } from "@/lib/shipping-countries";
import type { PaidBy } from "@/lib/unit-margin";

// CJ lookups from the browser, shared by the product editor and "Add to storefront".

export async function supplierCall<T>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch("/api/admin/suppliers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "CJ couldn't be reached. Please try again.");
  return data as T;
}

/** CJ's delivery price for each option on screen, a few at a time. Options CJ packs alike share one quote. */
export function useCjShipping(pid: string | null, productId: string | undefined, country: ShipCountry, wanted: CjVariant[]) {
  const [quotes, setQuotes] = useState<Record<string, CjShippingQuote | null>>({});
  const [payer, setPayer] = useState<Partial<Record<ShipCountry, { paidBy: PaidBy; freeFrom: number | null }>>>({});
  const [failed, setFailed] = useState<{ batch: string; message: string } | null>(null);
  const waiting = [...new Map(wanted.map((v) => [v.parcel, v])).values()].filter((v) => !(`${pid}:${country}:${v.parcel}` in quotes)).slice(0, 3);
  const batch = pid ? waiting.map((v) => `${v.vid}|${v.parcel}`).join(",") : "";
  const problem = batch && failed?.batch === `${country}:${batch}` ? failed.message : null;
  useEffect(() => {
    if (!batch || problem) return;
    let current = true;
    const asked = batch.split(",").map((entry) => entry.split("|"));
    supplierCall<CjShippingQuotes>({ action: "cj-shipping", pid, ...(productId ? { productId } : {}), country, vids: asked.map(([vid]) => vid) })
      .then((result) => {
        setQuotes((all) => ({ ...all, ...Object.fromEntries(asked.map(([vid, parcel]) => [`${pid}:${country}:${parcel}`, result.quotes[vid] ?? null])) }));
        setPayer((all) => ({ ...all, [country]: { paidBy: result.paidBy, freeFrom: result.freeFrom } }));
      })
      .catch((error: Error) => { if (current) setFailed({ batch: `${country}:${batch}`, message: error.message }); });
    return () => { current = false; };
  }, [batch, country, pid, productId, problem]);
  return { quoteFor: (v: CjVariant) => quotes[`${pid}:${country}:${v.parcel}`], payer: payer[country], problem, retry: () => setFailed(null) };
}
