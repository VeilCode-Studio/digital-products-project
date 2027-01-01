"use client";
import { RotateCcw } from "lucide-react";
import { domainMoney, type DomainPurchaseRecord } from "@/lib/domain-purchase-text";

const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));

/** Purchases that failed or are still under way: what happened, and where the money is. */
export function DomainPurchases({ purchases, onRetry }: { purchases: DomainPurchaseRecord[]; onRetry: (purchase: DomainPurchaseRecord) => void }) {
  if (!purchases.length) return null;
  return (
    <section className="dm-purchases" aria-labelledby="domain-purchases-title">
      <h2 id="domain-purchases-title">Domain purchases</h2>
      <ul className="es-card">
        {purchases.map((p) => (
          <li key={p.id}>
            <div className="dm-purchase-what">
              <strong>{p.domain}</strong>
              <span>{p.renewal && "Renewal · "}{domainMoney(p.amount)} · <time dateTime={p.date} suppressHydrationWarning>{day(p.date)}</time>{p.sandbox ? " · Test" : ""}</span>
            </div>
            <div className="dm-purchase-why">
              <span className={`dm-purchase-state is-${p.tone}`}>{p.label}</span>
              {p.reason && <p>{p.reason}</p>}
              {p.detail && <p>{p.detail}</p>}
              {p.reference && <p>Bank reference: <strong>{p.reference}</strong>. Your bank can use it to find the refund.</p>}
            </div>
            {p.retry && <button type="button" className="button secondary" onClick={() => onRetry(p)} aria-label={`Try again: ${p.domain}`}><RotateCcw size={15} aria-hidden="true" />Try again</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}
