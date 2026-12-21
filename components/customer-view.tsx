import { ArrowUpRight, FileText, Package, ShoppingBag } from "lucide-react";
import { money, revenueText, shortDate, type CustomerDetail } from "@/lib/platform-customers-shared";
import { StatePill } from "./customer-pill";
import { CustomerDanger, CustomerNoteForm, CustomerNotice, CustomerSupport } from "./customer-actions";

const HISTORY: Record<string, string> = {
  suspended: "Suspended", restored: "Restored", trial_extended: "Trial extended", password_reset: "Password reset sent",
  verification_resent: "Verification resent", partner_on: "Partner price granted", partner_off: "Partner price removed",
  note: "Note", exported: "Data downloaded", deleted: "Deleted",
};

function Facts({ title, rows, className = "" }: { title: string; rows: [string, React.ReactNode][]; className?: string }) {
  return (
    <section className={`cd-card ${className}`}>
      <h2>{title}</h2>
      <dl className="cd-facts">
        {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
    </section>
  );
}

export function CustomerView({ customer: c }: { customer: CustomerDetail }) {
  const live = c.payments.find((p) => p.status === "active") ?? c.payments[0];
  return (
    <div className="customers customer-detail">
      <header className="cd-hero">
        <span className="cd-avatar" aria-hidden="true">{(c.storeName || c.email).slice(0, 1).toUpperCase()}</span>
        <div>
          <h1>{c.storeName || "Unnamed"}</h1>
          <p>{c.email}</p>
        </div>
        <StatePill state={c.state} />
        {c.storeId && <a className="cd-btn is-primary cd-view" href={`/shops/${c.storeId}`} target="_blank" rel="noopener noreferrer">View store <ArrowUpRight size={17} aria-hidden="true" /></a>}
      </header>
      <CustomerNotice customer={c} />
      <dl className="cd-numbers">
        <div><dt>Sales</dt><dd>{revenueText(c.revenue)}</dd></div>
        <div><dt>Orders</dt><dd>{c.orders}</dd></div>
        <div><dt>Products live</dt><dd>{c.published} of {c.products}</dd></div>
        <div><dt>Subscribers</dt><dd>{c.subscribers}</dd></div>
        <div><dt>Last order</dt><dd>{shortDate(c.lastOrderAt)}</dd></div>
      </dl>
      <div className="cd-columns">
        <div className="cd-main">
          <Facts title="Account" rows={[
            ["Joined", shortDate(c.createdAt)],
            ["Last sign-in", shortDate(c.lastSignInAt)],
            ["Sign-in method", c.method === "google" ? "Google" : "Email and password"],
            ["Email verified", c.verified ? "Yes" : "No"],
            ["Setup", c.setupDone ? "Finished" : "Not finished"],
          ]} />
          <Facts title="Plan & payments" rows={[
            ["Plan", c.plan ? `${c.plan === "grow" ? "Grow" : "Launch"}, ${c.interval === "year" ? "yearly" : "monthly"}` : "None"],
            ["Trial ends", c.trialEnd ? shortDate(c.trialEnd) : "Not started"],
            ["Subscription", c.subscription ? <a href={c.subscription.url} target="_blank" rel="noopener noreferrer">{c.subscription.status}{c.subscription.cancelling ? ", ending" : ""} <ArrowUpRight size={13} aria-hidden="true" /></a> : "None"],
            ["Partner price", c.partner ? "Yes" : "No"],
            ["Takes payments", live ? `${live.status === "active" ? "Stripe connected" : "Stripe disconnected"}${live.livemode ? "" : " (test)"}` : "Not connected"],
          ]} />
          <section className="cd-card">
            <h2>Latest products</h2>
            {c.recentProducts.length ? (
              <ul className="cd-list">
                {c.recentProducts.map((p) => <li key={p.id}><span>{p.name}<small>{p.status}, added {shortDate(p.created_at)}</small></span><b>{p.price_amount == null ? "No price" : money(p.price_amount, p.currency ?? "usd")}</b></li>)}
              </ul>
            ) : <div className="cd-empty"><Package size={30} strokeWidth={1.6} aria-hidden="true" /><p>No products yet.</p></div>}
          </section>
          <section className="cd-card">
            <h2>Latest orders</h2>
            {c.recentOrders.length ? (
              <ul className="cd-list">
                {c.recentOrders.map((o) => <li key={o.id}><span>{shortDate(o.created_at)}<small>{o.kind ?? "digital"}{o.fulfillment_status ? `, ${o.fulfillment_status}` : ""}{o.refunded_amount ? ", refunded" : ""}</small></span><b>{money(o.amount_total, o.currency)}</b></li>)}
              </ul>
            ) : <div className="cd-empty"><ShoppingBag size={30} strokeWidth={1.6} aria-hidden="true" /><p>No orders yet.</p></div>}
          </section>
          <section className="cd-card cd-wide">
            <h2>History and notes</h2>
            <CustomerNoteForm id={c.id} />
            {c.history.length ? (
              <ul className="cd-history">
                {c.history.map((h) => <li key={h.id}><strong>{HISTORY[h.action] ?? h.action}</strong><time dateTime={h.created_at}>{shortDate(h.created_at)}</time>{h.detail && <p>{h.detail}</p>}</li>)}
              </ul>
            ) : <p className="cd-nothing"><FileText size={18} strokeWidth={1.6} aria-hidden="true" />Nothing recorded yet.</p>}
          </section>
        </div>
        <aside className="cd-side">
          <CustomerSupport customer={c} />
          <Facts title="Reach" rows={[
            ["Storefronts", c.storefronts],
            ["Domains", c.domainList.length ? c.domainList.map((d) => `${d.hostname}${d.status === "active" ? "" : " (pending)"}`).join(", ") : "None"],
            ["Apps installed", c.apps.length ? c.apps.join(", ") : "None"],
          ]} />
        </aside>
      </div>
      <CustomerDanger customer={c} />
    </div>
  );
}
