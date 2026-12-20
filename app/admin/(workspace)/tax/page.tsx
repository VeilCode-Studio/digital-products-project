import Link from "next/link";
import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { collectsTax } from "@/lib/tax";
import { taxOverview } from "@/lib/tax-setup";
import { monthParam, taxActivity, taxReport } from "@/lib/tax-report";
import { NavSection } from "@/components/admin-nav";
import { TaxAddress, TaxCollectSwitch, TaxRegistrations, TaxReportView, TaxThresholds } from "@/components/tax/tax-page";
import "../../tax.css";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "setup", label: "Setup" },
  { key: "thresholds", label: "Thresholds" },
  { key: "report", label: "Report" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const usd = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
function monthsAgo(n: number, now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - n, 1));
  return d.toISOString().slice(0, 7);
}

/** Sales tax: the merchant is the seller; PodStore adds tax where they're registered and shows them what to file. */
export default async function TaxPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const params = await searchParams;
  const tab: Tab = TABS.some((t) => t.key === params.tab) ? (params.tab as Tab) : "setup";
  const overview = await taxOverview(storeId);
  const [collect, activity] = await Promise.all([collectsTax(storeId), taxActivity(storeId, overview.registrations)]);
  const to = monthParam(params.to) ?? monthsAgo(0);
  const fromRaw = monthParam(params.from) ?? monthsAgo(2);
  const from = fromRaw > to ? to : fromRaw;
  const report = tab === "report" ? await taxReport(storeId, from, to) : [];
  const active = overview.registrations.filter((r) => r.status === "active");
  const watch = activity.locations.filter((l) => l.state === "over" || l.state === "near");
  const collected = activity.locations.reduce((sum, l) => sum + l.tax, 0);
  const collecting = collect && overview.ready && active.length > 0;
  const stripeTax = `https://dashboard.stripe.com/${overview.livemode ? "" : "test/"}tax`;
  const href = (key: Tab) => (key === "setup" ? "/admin/tax" : `/admin/tax?tab=${key}`);

  return (
    <>
      <NavSection href="/admin/tax" />
      <div className="admin-page-heading">
        <div>
          <span className="eyebrow">YOU SELL, WE WORK IT OUT</span>
          <h1>Sales tax</h1>
          <p>You&apos;re the seller, so tax registrations and filings are yours. PodStore adds sales tax and VAT at checkout only where you tell us you&apos;re registered, warns you as you near a threshold, and gives you the numbers to file.</p>
        </div>
      </div>

      <section className="tx-cards" aria-label="Where you stand">
        <article className={`tx-card ${collecting ? "is-good" : ""}`}>
          <span className="tx-card-label">Collecting tax</span>
          <strong>{collecting ? `${active.length} ${active.length === 1 ? "place" : "places"}` : "Not yet"}</strong>
          <p>{collecting ? "Added at checkout for shoppers there." : !overview.connected ? "Connect Stripe to start." : !active.length ? "Add a registration to start." : "Switch collection on in Setup."}</p>
        </article>
        <article className="tx-card">
          <span className="tx-card-label">Collected, last 12 months</span>
          <strong>{usd(collected)}</strong>
          <p>US dollar orders. The report has every currency.</p>
        </article>
        <article className={`tx-card ${watch.length ? "is-warn" : ""}`}>
          <span className="tx-card-label">Places to look at</span>
          <strong>{watch.length}</strong>
          <p>{watch.length ? `${watch.slice(0, 2).map((w) => w.name).join(", ")}${watch.length > 2 ? "…" : ""} near or over a threshold.` : "No US state is near its threshold."}</p>
        </article>
      </section>

      <nav className="tx-tabs" aria-label="Sales tax sections">
        {TABS.map((t) => (
          <Link key={t.key} href={href(t.key)} className={tab === t.key ? "is-active" : ""} aria-current={tab === t.key ? "page" : undefined} scroll={false}>
            {t.label}{t.key === "thresholds" && watch.length ? <span className="tx-dot" aria-label={`${watch.length} to look at`}>{watch.length}</span> : null}
          </Link>
        ))}
      </nav>

      {tab === "setup" && (
        <div className="tx-setup">
          {overview.unavailable && <p className="tx-alert" role="status">Stripe couldn&apos;t be reached just now, so your tax setup may look empty. Refresh in a moment.</p>}
          {!overview.connected ? (
            <section className="tx-panel tx-empty">
              <h2>Connect Stripe first</h2>
              <p>Tax is worked out on your own Stripe account, where your sales are paid.</p>
              <Link className="button primary" href="/admin/settings">Go to payments</Link>
            </section>
          ) : (
            <>
              <TaxAddress address={overview.headOffice} missing={overview.missing} />
              <TaxRegistrations registrations={overview.registrations} disabled={!overview.headOffice} />
              <TaxCollectSwitch collect={collect} ready={overview.ready} registrations={active.length} />
              <p className="tx-fineprint">
                Prices show before tax; shoppers see the tax at checkout. Stripe charges a small fee on each taxed sale.
                Not registered anywhere? Most sellers don&apos;t need to be until they pass a threshold, so keep an eye on <Link href={href("thresholds")}>Thresholds</Link>.{" "}
                <a href={stripeTax} target="_blank" rel="noopener noreferrer">Stripe Tax dashboard ↗</a>
              </p>
            </>
          )}
        </div>
      )}

      {tab === "thresholds" && <TaxThresholds activity={activity} stripeTax={`${stripeTax}/thresholds`} />}
      {tab === "report" && <TaxReportView rows={report} from={from} to={to} />}
    </>
  );
}
