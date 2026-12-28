"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, CircleAlert, Info, Loader2, PackageSearch } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { CJ_WALLET_URL } from "@/lib/cj-wallet-plan";

const CJ_KEYS_URL = "https://www.cjdropshipping.com/my.html";
const usd = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** A merchant's own CJ account: connect it with a key, see its wallet, or take it off. */
export function CjView({ connection, balance }: {
  connection: { status: "connected" | "reconnect"; keyHint: string; connectedAt: string; lastError: string | null } | null;
  /** Cents in the merchant's CJ wallet, or null when CJ didn't say. */
  balance: number | null;
}) {
  const router = useRouter();
  const [key, setKey] = useState(""), [pending, setPending] = useState<"connect" | "disconnect" | null>(null);
  const [error, setError] = useState(""), [confirming, setConfirming] = useState(false), [replacing, setReplacing] = useState(false);
  const working = connection?.status === "connected";

  async function send(action: "connect" | "disconnect") {
    setPending(action); setError("");
    try {
      const response = await fetch("/api/admin/cj", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action === "connect" ? { action, key } : { action }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "CJ couldn't be reached. Please try again.");
      setKey(""); setReplacing(false); setConfirming(false);
      toast.success(action === "connect" ? "CJ account connected" : "CJ account disconnected");
      router.refresh();
    } catch (cause) { setConfirming(false); setError((cause as Error).message); } finally { setPending(null); }
  }

  return <section className="workspace-panel conn-suppliers" id="cj" aria-labelledby="cj-title">
    <div className="panel-heading"><div>
      <h2 id="cj-title">Your CJ account</h2>
      <p>{working ? "Prices, delivery quotes and orders use your own account, and orders are paid from your CJ wallet." : "Search and price CJ products without one. Connect yours to order from CJ here, paid from your own CJ wallet."}</p>
    </div></div>
    <div className="conn-supplier">
      <div className="conn-supplier-head">
        <span className="conn-account-glyph is-cj"><PackageSearch size={19} aria-hidden="true" /></span>
        <div className="conn-supplier-title">
          <strong>CJ Dropshipping</strong>
          <span className={`conn-supplier-status ${working ? "is-ok" : connection ? "is-short" : "is-unknown"}`}>{working ? "Connected" : connection ? "Connect again" : "Not connected"}</span>
        </div>
        {connection && <div className="conn-supplier-actions">
          {working && <a className="button secondary conn-account-action" href={CJ_WALLET_URL} target="_blank" rel="noreferrer">Top up on CJ<ArrowUpRight size={15} aria-hidden="true" /></a>}
          {working && !replacing && <button type="button" className="button secondary conn-account-action" onClick={() => setReplacing(true)}>Change key</button>}
          <button type="button" className="button secondary conn-account-action" disabled={!!pending} onClick={() => setConfirming(true)}>Disconnect</button>
        </div>}
      </div>

      {working && <dl className="conn-supplier-stats is-three">
        <div><dt>Wallet balance</dt><dd>{balance === null ? "—" : usd(balance)}</dd><small>{balance === null ? "CJ didn't say just now" : "Pays for your CJ orders"}</small></div>
        <div><dt>Key</dt><dd>•••• {connection.keyHint}</dd><small>Connected {day(connection.connectedAt)}</small></div>
        <div><dt>Tracking</dt><dd>Daily</dd><small>Or press Check CJ for tracking in <Link href="/admin/fulfillment?status=ordered">Fulfilment</Link></small></div>
      </dl>}
      {connection && !working && <p className="conn-supplier-alert" role="status"><CircleAlert size={14} aria-hidden="true" /><span>{connection.lastError ?? "CJ stopped accepting your key."} Orders can&rsquo;t be placed with CJ until you connect again.</span></p>}

      {(!working || replacing) && <form className="cj-connect" onSubmit={(event) => { event.preventDefault(); void send("connect"); }}>
        <ol>
          <li><a href={CJ_KEYS_URL} target="_blank" rel="noreferrer">Open My CJ<ArrowUpRight size={13} aria-hidden="true" /></a>, then Authorization and API.</li>
          <li>Copy the whole value under API Key &amp; MCP Token, or press Add API to make one.</li>
          <li>Paste it here.</li>
        </ol>
        <div className="cj-connect-row">
          <label>
            <span>CJ API key</span>
            <input type="password" autoComplete="off" spellCheck={false} value={key} maxLength={300} onChange={(event) => setKey(event.target.value)} aria-invalid={!!error} />
          </label>
          <button type="submit" className="button primary" disabled={!key.trim() || !!pending}>{pending === "connect" && <Loader2 className="spin" size={15} aria-hidden="true" />}{pending === "connect" ? "Checking with CJ…" : "Connect CJ"}</button>
          {replacing && <button type="button" className="button secondary" onClick={() => { setReplacing(false); setKey(""); setError(""); }}>Cancel</button>}
        </div>
        <p className="conn-supplier-note"><Info size={14} aria-hidden="true" />PodStore checks the key with CJ, then stores it encrypted. Nothing is ordered or paid until you press the button on an order.</p>
      </form>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>

    <AlertDialog open={confirming} onOpenChange={setConfirming}>
      <AlertDialogContent className="confirm-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>Disconnect your CJ account?</AlertDialogTitle>
          <AlertDialogDescription>You can still search and price CJ products. Ordering from CJ here stops, and tracking for orders already placed won&rsquo;t update by itself. Your CJ account and its orders aren&rsquo;t changed.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="button secondary" disabled={!!pending}>Keep connected</AlertDialogCancel>
          <AlertDialogAction type="button" className="button danger" disabled={!!pending} onClick={() => void send("disconnect")}>{pending === "disconnect" ? "Disconnecting…" : "Disconnect"}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>;
}
