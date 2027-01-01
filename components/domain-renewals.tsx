"use client";
import { CalendarClock, RotateCcw } from "lucide-react";
import { canRenew, daysLeft, DAY, fullDay, RENEW_EARLY, RENEW_LATE, REMINDERS, type OwnedDomain } from "@/lib/domain-renewal-rules";

const left = (expires: string, now: number) => { const days = daysLeft(expires, now); return days <= 0 ? "expired" : days === 1 ? "1 day left" : `${days} days left`; };

/** At the top of the page while a domain bought here is about to expire, or just has. */
export function ExpiringDomains({ domains, now, closed, onRenew }: { domains: OwnedDomain[]; now: number; closed: boolean; onRenew: (hostname: string) => void }) {
  const due = domains.filter((d) => !d.renewing && daysLeft(d.expires, now) <= REMINDERS[0] && daysLeft(d.expires, now) > -RENEW_LATE);
  return due.map((domain) => {
    const over = daysLeft(domain.expires, now) <= 0;
    return <div key={domain.hostname} className="dm-expiring" role="status">
      <CalendarClock size={20} aria-hidden="true" />
      <p><strong>{domain.hostname} {over ? "expired" : "expires"} on {fullDay(domain.expires)}</strong>{over ? "Renew it soon. After a while, anyone can register it." : "Renew it, or your store and email on this domain stop working."}{closed && " Renewing is unavailable right now. We're fixing it."}</p>
      {!closed && <button type="button" className="button primary" onClick={() => onRenew(domain.hostname)} aria-label={`Renew ${domain.hostname}`}>Renew</button>}
    </div>;
  });
}

/** In a domain's panel: until when it is paid, and the button once it can be renewed. */
export function DomainTerm({ domain, now, closed, onRenew }: { domain: OwnedDomain; now: number; closed: boolean; onRenew: (hostname: string) => void }) {
  const over = daysLeft(domain.expires, now) <= 0, open = canRenew(domain.expires, now);
  return <section className="dm-term">
    <h4>Registration</h4>
    <p><strong>{over ? "Expired on" : "Paid until"} {fullDay(domain.expires)}</strong><small>{domain.renewing ? "A renewal is under way." : over ? "You may still be able to renew it." : open ? left(domain.expires, now) : `You can renew it from ${fullDay(new Date(Date.parse(domain.expires) - RENEW_EARLY * DAY).toISOString())}. We'll email you before it ends.`}</small></p>
    {open && !domain.renewing && (closed ? <small>Renewing is unavailable right now. We&apos;re fixing it.</small>
      : <button type="button" className="button secondary dm-open" onClick={() => onRenew(domain.hostname)}><RotateCcw size={16} aria-hidden="true" />Renew domain</button>)}
  </section>;
}
