import Link from "next/link";
import { ArrowUpRight, PlugZap, Wallet, Wrench } from "lucide-react";
import { CJ_WALLET_URL } from "@/lib/cj-wallet-plan";
import { INTEGRATION_NAMES, type IntegrationAlert } from "@/lib/integration-health";

// Where each provider's owner fixes access. CJ also names the page in its own message; that link wins when it's CJ's.
const FIX_URL: Record<IntegrationAlert["provider"], { href: string; label: string; host: RegExp }> = {
  cj: { href: "https://www.cjdropshipping.com/my.html#/authorize/APIStores", label: "Reactivate on CJ", host: /^(www\.)?cjdropshipping\.com$/i },
  cj_wallet: { href: CJ_WALLET_URL, label: "Top up on CJ", host: /^$/ },
};

/** Split the provider's message into readable text and the fix link it mentions (only on the provider's own site). */
function parse(alert: IntegrationAlert) {
  const fix = FIX_URL[alert.provider];
  let href = fix.href;
  const found = alert.message.match(/https?:\/\/\S+/)?.[0]?.replace(/[.,;)]+$/, "");
  if (found) {
    try { if (fix.host.test(new URL(found).hostname)) href = found; } catch {}
  }
  const text = alert.message
    .replace(/^CJ:\s*/i, "")
    .replace(/\s*Please visit\s+\S+\s+to reactivate it\.?/i, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return { href, label: fix.label, text: text || "The connection was refused." };
}

const since = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(new Date(iso)) : null;

/** The platform owner's alert across the admin when a platform-wide integration stops working. */
export function IntegrationAlertBanner({ alert }: { alert: IntegrationAlert }) {
  const { href, label, text } = parse(alert);
  const from = since(alert.failing_since);
  const wallet = alert.provider === "cj_wallet";
  return (
    <div role="alert" className="integration-alert">
      <span className="integration-alert-icon" aria-hidden="true">{wallet ? <Wallet size={20} /> : <PlugZap size={20} />}</span>
      <div className="integration-alert-copy">
        <span className="integration-alert-eyebrow"><i aria-hidden="true" />Action needed{from ? ` · since ${from}` : ""}</span>
        <strong>{wallet ? "Top up your CJ wallet" : `${INTEGRATION_NAMES[alert.provider]} stopped working`}</strong>
        <p>{wallet ? `${text} Orders can’t be placed with CJ until it covers them.` : `${text} Orders, tracking and supplier price checks are paused until it’s back.`}</p>
      </div>
      <div className="integration-alert-actions">
        <a href={href} target="_blank" rel="noreferrer" className="integration-alert-primary">{label}<ArrowUpRight size={15} /></a>
        <Link href={wallet ? "/admin/platform#cj-wallet" : "/admin/platform#integrations"} className="integration-alert-secondary"><Wrench size={14} />{wallet ? "Suggested amounts" : "Fix steps"}</Link>
      </div>
    </div>
  );
}
