import Link from "next/link";
import { ArrowUpRight, CircleAlert, Info, PackageSearch } from "lucide-react";
import { CJ_WALLET_URL } from "@/lib/cj-wallet-plan";
import { INTEGRATION_NAMES } from "@/lib/integration-health";
import type { SupplierSummary } from "@/lib/suppliers";

const usd = (cents: number | null | undefined) => cents == null ? "—" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const STATUS = {
  short: { label: "Can't pay for waiting orders", tone: "is-short" },
  low: { label: "Running low", tone: "is-low" },
  ok: { label: "Ready", tone: "is-ok" },
  unknown: { label: "Balance unknown", tone: "is-unknown" },
} as const;
const since = (iso: string | null) => iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : null;

/** The suppliers PodStore pays: CJ's wallet, what an order costs there, and anything failing. Platform workspace only. */
export function SuppliersView({ summary }: { summary: SupplierSummary }) {
  const { wallet, alerts, configured } = summary;
  const status = STATUS[configured ? wallet?.status ?? "unknown" : "unknown"];
  const per = wallet?.perOrder;
  const range = per && per.low !== null && per.high !== null && per.low !== per.high ? `${usd(per.low)} – ${usd(per.high)}` : null;
  const stats = [
    { label: "Wallet balance", value: usd(wallet?.balance), note: wallet?.balanceError ? "Couldn't read it just now" : "Pays for CJ orders" },
    { label: "Orders waiting", value: String(wallet?.waiting.count ?? 0), note: wallet?.waiting.count ? `About ${usd(wallet.waiting.estimate)} to place` : "Nothing to place" },
    { label: "One order costs", value: usd(per?.average), note: range ?? (per?.products.length ? "Product and postage" : "No costs yet") },
    { label: wallet?.shortfall ? "Short by" : "Add at least", value: usd(wallet?.shortfall || wallet?.minimumTopUp), note: wallet?.shortfall ? "To place the waiting orders" : "About one more order" },
  ];
  return (
    <section className="workspace-panel conn-suppliers" aria-labelledby="suppliers-title">
      <div className="panel-heading">
        <div>
          <h2 id="suppliers-title">Suppliers</h2>
          <p>The CJ wallet pays for dropshipped orders. Balance, costs and alerts here; top-ups happen on CJ.</p>
        </div>
      </div>
      <div className="conn-supplier">
        <div className="conn-supplier-head">
          <span className="conn-account-glyph is-cj"><PackageSearch size={19} aria-hidden="true" /></span>
          <div className="conn-supplier-title">
            <strong>CJ Dropshipping</strong>
            <span className={`conn-supplier-status ${configured ? status.tone : "is-unknown"}`}>{configured ? status.label : "API key not set"}</span>
          </div>
          <div className="conn-supplier-actions">
            <Link className="button secondary conn-account-action" href="/admin/fulfillment">Fulfilment queue</Link>
            <Link className="button secondary conn-account-action" href="/admin/platform#cj-wallet">Wallet details</Link>
            <a className="button primary conn-account-action" href={CJ_WALLET_URL} target="_blank" rel="noreferrer">Top up on CJ<ArrowUpRight size={15} aria-hidden="true" /></a>
          </div>
        </div>
        {configured && wallet && (
          <dl className="conn-supplier-stats">
            {stats.map((s) => <div key={s.label}><dt>{s.label}</dt><dd>{s.value}</dd><small>{s.note}</small></div>)}
          </dl>
        )}
        {configured && !wallet && <p className="conn-supplier-note"><Info size={14} aria-hidden="true" />CJ didn&rsquo;t answer in time. Open Wallet details to try again.</p>}
        {!configured && <p className="conn-supplier-note"><Info size={14} aria-hidden="true" />Set CJ&rsquo;s API key for this environment to read the wallet and costs.</p>}
        {alerts.map((a) => (
          <p key={a.provider} className="conn-supplier-alert" role="status">
            <CircleAlert size={14} aria-hidden="true" />
            <span><strong>{INTEGRATION_NAMES[a.provider]}</strong>{since(a.failing_since) ? ` · failing since ${since(a.failing_since)}` : ""} — {a.message}</span>
          </p>
        ))}
        {wallet?.sandbox && <p className="conn-supplier-note"><Info size={14} aria-hidden="true" />This environment places unpaid CJ sandbox orders. The live store pays from this wallet.</p>}
        {wallet && wallet.waiting.uncosted > 0 && <p className="conn-supplier-note"><Info size={14} aria-hidden="true" />{plural(wallet.waiting.uncosted, "waiting order")} {wallet.waiting.uncosted === 1 ? "has" : "have"} items without a CJ cost yet, so the estimate is low.</p>}
      </div>
    </section>
  );
}
