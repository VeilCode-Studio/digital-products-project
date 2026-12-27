import Link from "next/link";
import { ArrowRight, CreditCard, Megaphone, PackageSearch } from "lucide-react";
import { AppIcon } from "@/components/apps-view";
import type { AccountState, ConnectedAccount } from "@/lib/connected-accounts";

const STATE_LABELS: Record<AccountState, string> = {
  connected: "Connected", attention: "Needs attention", not_connected: "Not connected", not_installed: "App not installed", built_in: "Built in",
};

function AccountIcon({ account }: { account: ConnectedAccount }) {
  if (account.key === "printful" || account.key === "pinterest" || account.key === "google_merchant") return <AppIcon app={account.key} size={22} />;
  const Icon = account.key === "stripe" ? CreditCard : account.key === "cj" ? PackageSearch : Megaphone;
  return <span className={`conn-account-glyph is-${account.key}`}><Icon size={19} aria-hidden="true" /></span>;
}

/** Every outside account the workspace works with, each linking to where it's managed. */
export function AccountsView({ accounts }: { accounts: ConnectedAccount[] }) {
  const connected = accounts.filter((a) => a.state === "connected" || a.state === "built_in").length;
  const attention = accounts.filter((a) => a.state === "attention").length;
  return (
    <section className="workspace-panel" aria-labelledby="accounts-title">
      <div className="panel-heading">
        <div>
          <h2 id="accounts-title">Accounts</h2>
          <p>{connected} of {accounts.length} connected{attention ? ` · ${attention} need${attention === 1 ? "s" : ""} attention` : ""}. Each one is managed on its own page; this list shows them together.</p>
        </div>
      </div>
      <ul className="conn-accounts">
        {accounts.map((account) => (
          <li key={account.key} className={`conn-account is-${account.state}`}>
            <AccountIcon account={account} />
            <div className="conn-account-main">
              <div className="conn-account-title"><strong>{account.name}</strong><span className={`conn-account-state is-${account.state}`}>{STATE_LABELS[account.state]}</span></div>
              <p>{account.purpose}</p>
              <small>{account.detail}</small>
            </div>
            {account.action && (account.action.href.startsWith("/api/")
              // The OAuth start is a route handler, not a page: a plain link so the browser follows its redirect.
              ? <a className={`button ${account.state === "connected" || account.state === "built_in" ? "secondary" : "primary"} conn-account-action`} href={account.action.href}>{account.action.label} <ArrowRight size={15} aria-hidden="true" /></a>
              : <Link className={`button ${account.state === "connected" || account.state === "built_in" ? "secondary" : "primary"} conn-account-action`} href={account.action.href}>{account.action.label} <ArrowRight size={15} aria-hidden="true" /></Link>)}
          </li>
        ))}
      </ul>
    </section>
  );
}
