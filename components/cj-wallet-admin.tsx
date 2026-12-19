"use client";
import { useState } from "react";
import { ArrowUpRight, CircleAlert, CircleCheck, CreditCard, Info, RefreshCw, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CJ_WALLET_URL, FREE_CJ_ACTIONS, LOW_BALANCE_ORDERS, POSTAGE_ESTIMATE, WALLET_PAID_ACTIONS } from "@/lib/cj-wallet-plan";
import type { CjWallet } from "@/lib/cj-wallet";

const usd = (cents: number | null) => cents === null ? "—" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const STATUS: Record<CjWallet["status"], { label: string; tone: string }> = {
  short: { label: "Can't pay for waiting orders", tone: "is-short" },
  low: { label: "Running low", tone: "is-low" },
  ok: { label: "Ready", tone: "is-ok" },
  unknown: { label: "Balance unknown", tone: "is-unknown" },
};

/** What the CJ wallet pays for, how much is in it, and how much to add. Platform controls. */
export function CjWalletAdmin({ initial }: { initial: CjWallet | null }) {
  const [wallet, setWallet] = useState(initial), [pending, setPending] = useState(false), [note, setNote] = useState("");
  async function refresh() {
    setPending(true); setNote("");
    try {
      const r = await fetch("/api/platform/cj-wallet", { cache: "no-store" }), data = await r.json();
      if (!r.ok) throw Error(data.error || "Couldn't read the wallet.");
      setWallet(data.wallet);
    } catch (e) { setNote(e instanceof Error ? e.message : "Please try again."); }
    finally { setPending(false); }
  }
  const status = STATUS[wallet?.status ?? "unknown"];
  const products = wallet?.perOrder.products ?? [];
  return (
    <section id="cj-wallet" className="platform-feature-history cj-wallet" aria-labelledby="cj-wallet-heading">
      <header>
        <div>
          <span className="eyebrow">SUPPLIER WALLET</span>
          <h2 id="cj-wallet-heading"><Wallet size={20} />CJ wallet</h2>
        </div>
        <div className="cj-wallet-head-actions">
          <Button type="button" variant="outline" className="action-btn is-neutral" disabled={pending} onClick={() => void refresh()}><RefreshCw size={15} className={pending ? "spin" : undefined} />{pending ? "Checking…" : "Refresh"}</Button>
          <a href={CJ_WALLET_URL} target="_blank" rel="noreferrer" className="action-btn is-primary cj-wallet-link">Top up on CJ<ArrowUpRight size={15} /></a>
        </div>
      </header>

      <div className="cj-wallet-stats">
        <div className={`cj-wallet-balance ${status.tone}`}>
          <span>Balance</span>
          <strong>{usd(wallet?.balance ?? null)}</strong>
          <em>{wallet?.status === "short" ? <CircleAlert size={13} /> : <CircleCheck size={13} />}{status.label}</em>
        </div>
        <div>
          <span>Waiting to be ordered</span>
          <strong>{plural(wallet?.waiting.count ?? 0, "order")}</strong>
          <em>{wallet?.waiting.count ? `needs about ${usd(wallet.waiting.estimate)}` : "nothing to pay for right now"}</em>
        </div>
        <div>
          <span>Smallest top-up</span>
          <strong>{wallet?.minimumTopUp ? usd(wallet.minimumTopUp) : wallet?.minimumTopUp === 0 ? "None needed" : "—"}</strong>
          <em>{wallet?.shortfall ? "to place every waiting order" : wallet?.minimumTopUp === 0 ? "your balance covers what’s waiting" : `enough for one average order (${usd(wallet?.perOrder.average ?? POSTAGE_ESTIMATE)})`}</em>
        </div>
      </div>
      {wallet?.balanceError && <p className="cj-wallet-warn"><CircleAlert size={14} />{wallet.balanceError}</p>}
      {wallet?.sandbox && <p className="cj-wallet-info"><Info size={14} />This environment places unpaid CJ sandbox orders, so nothing here is charged. The live store pays from this wallet.</p>}

      <h3 className="cj-wallet-subhead">Needs wallet credit first</h3>
      <ul className="cj-wallet-actions">
        {WALLET_PAID_ACTIONS.map((a) => (
          <li key={a.title}><CreditCard size={16} /><div><strong>{a.title}</strong><span>{a.where}</span><p>{a.charge}</p></div></li>
        ))}
      </ul>
      <p className="cj-wallet-free"><strong>Free, no credit needed:</strong> {FREE_CJ_ACTIONS.join(" · ")}.</p>

      <h3 className="cj-wallet-subhead">Suggested top-ups</h3>
      <div className="cj-wallet-suggestions">
        {(wallet?.suggestions ?? []).map((s) => (
          <a key={s.label} href={CJ_WALLET_URL} target="_blank" rel="noreferrer">
            <span>{s.label}</span><strong>{usd(s.amount)}</strong><em>{s.detail}</em>
          </a>
        ))}
      </div>

      <h3 className="cj-wallet-subhead">What one order costs you on CJ</h3>
      {products.length ? (
        <div className="cj-wallet-table" role="table" aria-label="CJ cost per order">
          <div role="row" className="is-head"><span role="columnheader">Product</span><span role="columnheader">Product cost</span><span role="columnheader">Postage</span><span role="columnheader">Per order</span></div>
          {products.slice(0, 12).map((p, i) => (
            <div role="row" key={`${p.name}-${p.label}-${i}`}>
              <span role="cell">{p.name}{p.label !== "Default" ? <small> · {p.label}</small> : null}</span>
              <span role="cell">{usd(p.product)}</span>
              <span role="cell">{usd(p.postage)}{p.postageEstimated ? <small> est.</small> : null}</span>
              <span role="cell"><strong>{usd(p.total)}</strong></span>
            </div>
          ))}
        </div>
      ) : (
        <p className="platform-history-empty">No CJ variant has a cost yet. Costs fill in at the next daily check once variants link to CJ.</p>
      )}
      <p className="cj-wallet-footnote">
        Estimates use each variant’s CJ cost and, where CJ’s postage isn’t recorded, about {usd(POSTAGE_ESTIMATE)} for a light parcel to the US. CJ charges the real postage of the method you pick, so keep a little extra. CJ doesn’t publish a minimum top-up; its wallet takes a custom amount. “Running low” means less than {LOW_BALANCE_ORDERS} average orders. When orders are waiting and the wallet can’t cover them, you get an email (at most once a day) and a banner across the admin.
      </p>
      {note && <p role="status" className="integration-health-note">{note}</p>}
    </section>
  );
}
