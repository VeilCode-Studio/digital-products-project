import Link from "next/link";
import { ArrowUpRight, ChevronDown, Sparkles } from "lucide-react";
import { FEATURE_LOG } from "@/lib/feature-log";

const day = (value: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));

/** The "New features" section under Platform controls: every feature added, with its date. */
export function FeatureLog() {
  const latest = FEATURE_LOG[0]?.added;
  const recent = FEATURE_LOG.filter((f) => f.added === latest).length;
  return (
    <details className="platform-feature-log">
      <summary>
        <span className="platform-feature-log-icon" aria-hidden="true"><Sparkles size={18} /></span>
        <span className="platform-feature-log-title">
          <span className="eyebrow">WHAT&apos;S BEEN BUILT</span>
          <strong>New features <span className="count">{FEATURE_LOG.length}</span></strong>
          <small>{latest ? `${recent} added on ${day(latest)}` : "Nothing yet"}</small>
        </span>
        <ChevronDown size={18} className="platform-feature-log-chevron" aria-hidden="true" />
      </summary>
      <ol className="platform-feature-log-list">
        {FEATURE_LOG.map((f) => (
          <li key={`${f.added}-${f.name}`}>
            <time dateTime={f.added}>{day(f.added)}</time>
            <div>
              <strong>
                {f.name}
                <span className={`platform-feature-log-area is-${f.area.toLowerCase()}`}>{f.area}</span>
                {f.added === latest && <span className="platform-feature-log-new">New</span>}
              </strong>
              <p>{f.summary}</p>
            </div>
            {f.href && (
              <Link href={f.href} className="platform-feature-log-open" aria-label={`Open ${f.name}`}>
                Open <ArrowUpRight size={14} aria-hidden="true" />
              </Link>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}
