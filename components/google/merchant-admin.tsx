"use client";
// The Connect links are plain <a>: connecting must be a full page load, because the route redirects to Google.
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowUpRight, Check, CircleAlert, Clock, Copy, LoaderCircle, Plug, RefreshCw, Store, Unplug } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import type { MerchantAccount, MerchantOverview, MerchantQuestion, MerchantStatus, MerchantStorefront } from "@/lib/google-merchant-shared";
import type { ListingRow } from "@/lib/google-listings";
import { ProductDetails } from "./product-details";

type Reply = { overview?: MerchantOverview; question?: MerchantQuestion | null; fetched?: boolean; note?: string | null; revoked?: boolean };
export async function callMerchant<T = Reply>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const response = await fetch("/api/admin/google-merchant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, action }) });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || "Something went wrong. Please try again.");
  return json as T;
}
const CONNECT = "/api/integrations/google-merchant/connect";
const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" }).format(new Date(iso));
const plural = (count: number, word: string) => `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;

function Out({ href, children }: { href: string; children: React.ReactNode }) {
  return <a className="gm-link" href={href} target="_blank" rel="noreferrer">{children}<ArrowUpRight size={13} aria-hidden /></a>;
}
function CopyBox({ text, label }: { text: string; label: string }) {
  return (
    <span className="gm-copy"><code>{text}</code>
      <button type="button" aria-label={`Copy ${label}`} onClick={() => void navigator.clipboard.writeText(text).then(() => toast.success("Copied"), () => toast.error("Select the text and copy it instead."))}><Copy size={14} aria-hidden /></button>
    </span>
  );
}

type Dialog = { title: string; text: string; confirm: string; option?: string; danger?: boolean; run: (option: boolean) => void };

export function GoogleMerchantAdmin({ initial, initialListings, notice, initialTab, find, shop }: {
  initial: MerchantOverview; initialListings: ListingRow[] | null; notice: { ok: boolean; message: string } | null; initialTab: "connection" | "products";
  /** A product to show first, chosen elsewhere (?product=). */
  find?: string;
  /** A storefront or single-product store to show first (?shop=). */
  shop?: string;
}) {
  const [data, setData] = useState(initial);
  const [listings, setListings] = useState(initialListings);
  const [tab, setTab] = useState(initialTab);
  const [busy, setBusy] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [option, setOption] = useState(false);
  const [chosen, setChosen] = useState(data.storefronts.find((entry) => entry.id === shop)?.id ?? data.storefronts[0]?.id ?? "");
  const connection = data.connection, live = connection?.status === "connected";
  const front = data.storefronts.find((entry) => entry.id === chosen) ?? data.storefronts[0];
  const attention = listings?.filter((row) => row.state === "live" && row.problems.length).length ?? 0;
  const ask = (next: Dialog) => { setOption(false); setDialog(next); };

  // Google may have just ended the approval: show Reconnect without a reload.
  const failed = useCallback((message: string) => {
    if (/approval has ended/.test(message)) setData((now) => ({ ...now, connection: now.connection && { ...now.connection, status: "reconnect", lastError: message } }));
  }, []);

  async function act(action: string, body: Record<string, unknown> = {}, success?: string): Promise<Reply | null> {
    setBusy(action);
    try {
      const reply = await callMerchant(action, body);
      if (reply.overview) setData(reply.overview);
      if (reply.question) question(action, body, reply.question);
      else if (reply.note) toast.info(reply.note, { duration: 10_000 });
      else if (success) toast.success(success);
      return reply;
    } catch (error) {
      toast.error((error as Error).message);
      failed((error as Error).message);
      return null;
    } finally { setBusy(null); }
  }

  /** Google already has something there: say what, and carry on only with a yes. */
  function question(action: string, body: Record<string, unknown>, asked: MerchantQuestion) {
    const again = (yes: Record<string, unknown>, success: string) => () => void act(action, { ...body, ...yes }, success);
    if (asked.needs === "replace_website") ask({
      title: "Replace the website in Merchant Center?", confirm: "Replace the website",
      text: `This account's website is ${asked.current}. A Merchant Center account has one website, so using your storefront removes the claim on that one, and Google stops showing products that link to it.`,
      run: again({ replace: asked.current }, "Website claimed."),
    });
    else if (asked.needs === "take_over") ask({
      title: "Take over the claim?", confirm: "Take over the claim",
      text: "Another Merchant Center account has claimed this website. Taking it over ends that account's claim, and its products stop showing.",
      run: again({ takeOver: true }, "Website claimed."),
    });
    else if (asked.needs === "adopt") ask({
      title: "Use the feed that's already there?", confirm: "Use this feed",
      text: `“${asked.source.title}” already reads this storefront's products. PodStore will use it as it is and won't change its settings, so your products aren't listed twice.`,
      run: again({ adopt: asked.source.name }, "Google is reading your products."),
    });
    else ask({
      title: "Add PodStore's product feed?", confirm: "Add the feed",
      text: `This account already gets products from ${asked.sources.map((name) => `“${name}”`).join(", ")}. PodStore adds its own beside ${asked.sources.length === 1 ? "it and doesn't change it" : "them and doesn't change them"}. If the same products are in both, Google may list them twice.`,
      run: again({ alongside: true }, "Google is reading your products."),
    });
  }

  if (!data.configured) return <section className="workspace-panel" role="status"><span className="eyebrow">COMING SOON</span><h2>Google Merchant Center isn&apos;t switched on for PodStore yet.</h2><p>Check back shortly.</p></section>;

  const ours = data.storefronts.some((entry) => entry.dataSource?.ours);
  return (
    <div className="gm">
      {notice && (live || !notice.ok) && <p className={`gm-notice ${notice.ok ? "is-ok" : "is-bad"}`} role="status">{notice.ok ? <Check size={15} aria-hidden /> : <CircleAlert size={15} aria-hidden />}{notice.message}</p>}
      <section className={`gm-bar ${live ? "is-ok" : connection ? "is-warn" : ""}`}>
        <span className="gm-bar-icon"><Store size={20} aria-hidden /></span>
        <div>
          <strong>{live ? "Google is connected" : connection ? "Reconnect Google" : "Connect your Google account"}</strong>
          <span>{live
            ? `Since ${day(connection.connectedAt)}.${connection.expiresAt ? ` Google will ask you to approve again around ${day(connection.expiresAt)}.` : ""}`
            : connection ? "Google's approval has ended. Approve it again to carry on; your settings are kept, and Google still reads your feed every day."
              : "Sign in with the Google account you use for Merchant Center. PodStore can then manage your product feed and read product statuses there."}</span>
        </div>
        <div className="gm-actions">
          {!live && <a className="action-btn is-primary" href={CONNECT}><Plug aria-hidden />{connection ? "Reconnect" : "Connect Google"}</a>}
          {connection && <button type="button" className="action-btn is-neutral" disabled={!!busy} onClick={() => ask({
            title: "Disconnect Google?", confirm: "Disconnect", danger: true,
            text: "PodStore's access ends and the stored tokens are deleted. Your products stay in Merchant Center, and Google keeps reading the feed there unless you remove it.",
            option: live && ours ? "Also remove the product feed PodStore created in my Merchant Center account. Its products leave Google." : undefined,
            run: (removeSources) => void act("disconnect", { removeSources }).then((reply) => {
              if (!reply) return;
              if (reply.revoked === false) toast.warning("Disconnected and deleted here, but Google didn't confirm. Remove PodStore on your Google Account's connections page too.", { duration: 12_000 });
              else toast.success("Google disconnected.");
            }),
          })}><Unplug aria-hidden />Disconnect</button>}
        </div>
      </section>

      <nav className="gm-tabs" aria-label="Google Merchant Center sections">
        <button type="button" aria-current={tab === "connection" ? "page" : undefined} onClick={() => setTab("connection")}>Storefronts</button>
        <button type="button" aria-current={tab === "products" ? "page" : undefined} onClick={() => setTab("products")}>Product details{attention > 0 && <span className="gm-count" aria-label={`${attention} need details`}>{attention}</span>}</button>
      </nav>

      {tab === "products" ? <ProductDetails find={find} rows={listings} onRows={setListings} />
        : !front ? !data.stores.length && <section className="workspace-panel gm-empty"><h2>Create a storefront first</h2><p>Merchant Center lists the products of a storefront.</p><Link className="action-btn is-primary" href="/admin/site">Open Storefronts</Link></section>
          : <>
            {data.storefronts.length > 1 && <div className="gm-shops" role="group" aria-label="Storefront">
              {data.storefronts.map((entry) => <button key={entry.id} type="button" aria-pressed={entry.id === front.id} onClick={() => setChosen(entry.id)}>{entry.name}{entry.dataSource && <Check size={14} aria-label="set up" />}</button>)}
            </div>}
            <StorefrontCard key={front.id} front={front} live={live} connected={!!connection} autoVerify={data.autoVerify} busy={busy} act={act} failed={failed} ask={ask} goToProducts={() => setTab("products")} missing={listings?.filter((row) => row.shopId === front.id && row.state === "live" && row.problems.length).length ?? 0} />
          </>}

      {tab === "connection" && data.stores.length > 0 && <SingleStores stores={data.stores} first={shop} />}
      {data.platformOwner && live && tab === "connection" && <Registration ask={ask} />}

      <AlertDialog open={!!dialog} onOpenChange={(open) => { if (!open) setDialog(null); }}>
        {dialog && <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>{dialog.title}</AlertDialogTitle><AlertDialogDescription>{dialog.text}</AlertDialogDescription></AlertDialogHeader>
          {dialog.option && <label className="gm-option"><Checkbox checked={option} onCheckedChange={(next) => setOption(next === true)} /><span>{dialog.option}</span></label>}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className={`action-btn ${dialog.danger ? "is-danger" : "is-primary"}`} onClick={() => { setDialog(null); dialog.run(option); }}>{dialog.confirm}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>}
      </AlertDialog>
    </div>
  );
}

/** Adding a feed in Merchant Center by hand: for single-product stores, and for anyone who'd rather not connect Google. */
function FeedByHand({ id, url, feedUrl, published }: { id: string; url: string; feedUrl: string; published: boolean }) {
  return (
    <ol className="gm-three">
      <li><h4>Add your website</h4><p>In <Out href="https://merchants.google.com/">Merchant Center</Out>, add this address, then verify and claim it. If Google gives you a tag, paste it in <Link href={`/admin/channels?store=${id}`}>Channels</Link>, under Search Console.</p><CopyBox text={`${url}/`} label="your store's address" /></li>
      <li><h4>Add the product feed</h4><p>Under <strong>Products</strong>, choose <strong>Add products from a file</strong>, then <strong>Add a link to your file</strong>.</p><CopyBox text={feedUrl} label="the feed address" /></li>
      <li><h4>Turn on free listings</h4><p>{published ? "" : "Publish the store first, so the feed has something in it. "}Ask Google to fetch the file daily. Reviews of new products usually take a few days.</p></li>
    </ol>
  );
}

function SingleStores({ stores, first }: { stores: MerchantOverview["stores"]; first?: string }) {
  const [open, setOpen] = useState(stores.find((store) => store.id === first)?.id ?? (stores.length === 1 ? stores[0].id : ""));
  const panel = useRef<HTMLElement>(null), asked = !!first && open === first;
  // Arriving for one of these, its steps are what the merchant came for, below the storefronts.
  const arrived = useRef(asked);
  useEffect(() => { if (arrived.current) panel.current?.scrollIntoView({ block: "start" }); }, []);
  return (
    <section ref={panel} className="workspace-panel gm-card gm-singles-panel">
      <header><div><h2>Single-product stores</h2><p className="gm-fine">Each has a product feed of its own, kept up to date by PodStore. You add it in Merchant Center yourself.</p></div></header>
      <ul className="gm-singles">{stores.map((store) => <li key={store.id}>
        <button type="button" aria-expanded={open === store.id} onClick={() => setOpen(open === store.id ? "" : store.id)}><strong>{store.name}</strong><small>{store.published ? "Live" : "Draft"}</small><span>{open === store.id ? "Hide steps" : "Add its feed"}</span></button>
        {open === store.id && <FeedByHand id={store.id} url={store.url} feedUrl={store.feedUrl} published={store.published} />}
      </li>)}</ul>
    </section>
  );
}

type Act = (action: string, body?: Record<string, unknown>, success?: string) => Promise<Reply | null>;
const STEPS = ["Account", "Website", "Products", "Google's review"] as const;

function StorefrontCard({ front, live, connected, autoVerify, busy, act, failed, ask, goToProducts, missing }: {
  front: MerchantStorefront; live: boolean; connected: boolean; autoVerify: boolean; busy: string | null; act: Act; failed: (message: string) => void; ask: (dialog: Dialog) => void; goToProducts: () => void; missing: number;
}) {
  const done = [!!front.account, front.claimed, !!front.dataSource, false];
  const next = !front.account ? 0 : front.dataSource ? 3 : front.claimed ? 2 : 1;
  const [picked, setPicked] = useState<number | null>(null);
  const step = picked !== null && picked <= next ? picked : next;
  const notes = [front.account?.name ?? "Choose which one to use", front.claimed ? "Claimed" : front.claimedElsewhere ? "Your address changed" : "Verify and claim it",
    front.dataSource ? "Sent to Google every day" : "Send them to Google", front.dataSource ? "See what's approved" : "After your products are sent"];
  // Moving on shows the new step rather than the one just finished.
  const go: Act = async (...args) => { const reply = await act(...args); if (reply && !reply.question) setPicked(null); return reply; };
  return (
    <section className="workspace-panel gm-card">
      <header>
        <div><h2>{front.name}</h2><Out href={front.url}>{front.url.replace(/^https:\/\//, "")}</Out></div>
        {front.account && <button type="button" className="gm-quiet" disabled={!!busy} onClick={() => ask({
          title: `Unlink ${front.account!.name}?`, confirm: "Unlink", danger: true,
          text: "PodStore stops working with this Merchant Center account for this storefront. Its website and products stay as they are in Merchant Center.",
          option: live && front.dataSource?.ours ? "Also remove the product feed PodStore created there. Its products leave Google." : undefined,
          run: (removeSource) => void go("unlink", { storefrontId: front.id, removeSource }, "Account unlinked."),
        })}>Unlink account</button>}
      </header>
      <ol className="gm-steps">
        {STEPS.map((label, index) => (
          <li key={label} className={`${done[index] ? "is-done" : ""}${index === step ? " is-open" : ""}`}>
            <button type="button" disabled={index > next} aria-current={index === step ? "step" : undefined} onClick={() => setPicked(index)}>
              <span className="gm-step-mark">{done[index] ? <Check size={14} aria-label="Done" /> : index + 1}</span>
              <span><strong>{label}</strong><small>{notes[index]}</small></span>
            </button>
          </li>
        ))}
      </ol>
      <div className="gm-body">
        {!live ? <div className="gm-lead"><h3>{connected ? "Reconnect Google to carry on" : "Connect Google to start"}</h3><p>{connected ? "Everything you set up is still here." : "You sign in on Google's own page and choose what to allow. PodStore asks to manage your Merchant Center products and to verify your website."}</p><a className="action-btn is-primary" href={CONNECT}><Plug aria-hidden />{connected ? "Reconnect" : "Connect Google"}</a>
          {!connected && <details className="gm-byhand"><summary>Rather not connect? Add the feed yourself</summary><FeedByHand id={front.id} url={front.url} feedUrl={front.feedUrl} published={front.published} /></details>}</div>
          : step === 0 ? <AccountStep front={front} busy={busy} go={go} failed={failed} />
            : step === 1 ? <WebsiteStep front={front} autoVerify={autoVerify} busy={busy} go={go} />
              : step === 2 ? <ProductsStep front={front} busy={busy} go={go} missing={missing} goToProducts={goToProducts} />
                : <ReviewStep front={front} busy={busy} act={act} failed={failed} />}
      </div>
    </section>
  );
}

function AccountStep({ front, busy, go, failed }: { front: MerchantStorefront; busy: string | null; go: Act; failed: (message: string) => void }) {
  const [accounts, setAccounts] = useState<MerchantAccount[] | null>(null);
  const [error, setError] = useState("");
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let current = true;
    callMerchant<{ accounts: MerchantAccount[] }>("accounts").then((reply) => { if (current) setAccounts(reply.accounts); }, (failure: Error) => { if (current) { setError(failure.message); failed(failure.message); } });
    return () => { current = false; };
  }, [asked, failed]);
  const again = () => { setAccounts(null); setError(""); setAsked((n) => n + 1); };
  if (error) return <div className="gm-lead"><h3>Your accounts couldn&apos;t be loaded</h3><p role="alert">{error}</p><button type="button" className="action-btn is-neutral" onClick={again}><RefreshCw aria-hidden />Try again</button></div>;
  if (!accounts) return <p className="gm-wait" role="status"><LoaderCircle size={16} className="gc-spin" aria-hidden />Asking Google for your accounts…</p>;
  if (!accounts.length) return (
    <div className="gm-split">
      <div className="gm-lead"><h3>You don&apos;t have a Merchant Center account yet</h3><p>It&apos;s free, and it&apos;s where Google keeps your products. Create one, then come back here.</p>
        <div className="gm-row"><a className="action-btn is-primary" href="https://merchants.google.com/" target="_blank" rel="noreferrer">Create one with Google<ArrowUpRight aria-hidden /></a><button type="button" className="action-btn is-neutral" onClick={again}><RefreshCw aria-hidden />I&apos;ve created it</button></div>
      </div>
      <ol className="gm-list"><li>Sign in with the same Google account you connected here.</li><li>Enter your business name and the country it&apos;s registered in.</li><li>Choose that you sell online. Skip adding your website and products: PodStore does both.</li></ol>
    </div>
  );
  return (
    <>
      <div className="gm-lead"><h3>Which account should {front.name} use?</h3><p>Each Merchant Center account has one website, so each storefront needs its own.</p></div>
      <ul className="gm-accounts">
        {accounts.map((account) => {
          const current = front.account?.id === account.id;
          return <li key={account.id} className={current ? "is-current" : ""}>
            <div><strong>{account.name}{account.test && <em>Test</em>}</strong><small>{account.id}</small><small>{account.website ? account.website.replace(/^https?:\/\//, "").replace(/\/$/, "") : "No website yet"}</small></div>
            {current ? <span className="gm-ok"><Check size={14} aria-hidden />In use</span>
              : <button type="button" className="action-btn is-neutral" disabled={!!busy || !!front.dataSource} onClick={() => void go("link", { storefrontId: front.id, accountId: account.id }, `${front.name} now uses ${account.name}.`)}>Use this account</button>}
          </li>;
        })}
      </ul>
      {front.dataSource && <p className="gm-fine">To use another account, unlink this one first.</p>}
    </>
  );
}

function WebsiteStep({ front, autoVerify, busy, go }: { front: MerchantStorefront; autoVerify: boolean; busy: string | null; go: Act }) {
  const [code, setCode] = useState("");
  const [byHand, setByHand] = useState(false);
  const auto = autoVerify && !byHand;
  const claim = <button type="button" className="action-btn is-primary" disabled={!!busy || !front.published} onClick={() => void go("claim", { storefrontId: front.id }, "Website claimed.")}>{busy === "claim" ? <LoaderCircle className="spin" aria-hidden /> : <Check aria-hidden />}{auto ? "Verify and claim" : "Claim website"}</button>;
  if (front.claimed) return <div className="gm-lead"><h3>Your website is claimed</h3><p>Google accepts products that link to {front.url.replace(/^https:\/\//, "")}. Keep this app installed so Google can keep checking it.</p></div>;
  return (
    <>
      <div className="gm-lead"><h3>Show Google this website is yours</h3>
        <p>{front.claimedElsewhere ? `You claimed ${front.claimedElsewhere}, but this storefront has a new address. Claim the new one so its products keep showing.` : "Google only lists products from a website you've verified and claimed."}</p></div>
      {!front.published && <p className="gm-notice is-bad"><CircleAlert size={15} aria-hidden /><span>This storefront isn&apos;t published, so Google can&apos;t visit it. <Link href="/admin/site">Publish it first</Link>.</span></p>}
      {front.sharedAddress && <p className="gm-notice"><CircleAlert size={15} aria-hidden /><span>This storefront uses PodStore&apos;s shared address, and Google may refuse to let you claim part of a shared website. <Link href="/admin/domains">Connect your own domain or subdomain</Link> first if you can.</span></p>}
      {autoVerify
        ? <p className="gm-fine">{auto ? "PodStore adds Google's tag to your storefront, asks Google to check it, then claims the website for your account." : "Follow these steps, or "}
            {!auto && <button type="button" className="gm-inline" onClick={() => setByHand(false)}>let PodStore do it</button>}{!auto && "."}</p>
        : <p className="gm-fine">PodStore can do this for you: <a href={CONNECT}>approve Google again</a> and leave site verification ticked.</p>}
      {auto ? <div className="gm-row">{claim}<button type="button" className="action-btn is-neutral" disabled={!!busy} onClick={() => setByHand(true)}>Do it yourself</button></div> : (
        <ol className="gm-three">
          <li><h4>Get your tag from Google</h4><p>Open <Out href="https://search.google.com/search-console/welcome">Search Console</Out> with the same Google account. Under <strong>URL prefix</strong>, paste this address, then choose <strong>HTML tag</strong> and copy it.</p><CopyBox text={`${front.url}/`} label="your website's address" /></li>
          <li><h4>Paste it here</h4><p>PodStore adds it to your storefront for you.</p>
            <form className="gm-paste" onSubmit={(event) => { event.preventDefault(); void go("verifyCode", { storefrontId: front.id, code }, "Google's tag is on your storefront.").then((reply) => { if (reply) setCode(""); }); }}>
              <input aria-label="Google's HTML tag" value={code} onChange={(event) => setCode(event.target.value)} placeholder={front.verifyCode ? "Added. Paste another to replace it" : '<meta name="google-site-verification" …>'} maxLength={400} autoComplete="off" />
              <button type="submit" className="action-btn is-neutral" disabled={!!busy || !code.trim()}>Add tag</button>
            </form>
            {front.verifyCode && <span className="gm-ok"><Check size={14} aria-hidden />On your storefront now</span>}</li>
          <li><h4>Verify, then claim</h4><p>Press <strong>Verify</strong> in Search Console. When Google says it&apos;s verified, claim the website here. Already verified there? Go straight to this step.</p>{claim}</li>
        </ol>
      )}
    </>
  );
}

function ProductsStep({ front, busy, go, missing, goToProducts }: { front: MerchantStorefront; busy: string | null; go: Act; missing: number; goToProducts: () => void }) {
  return (
    <div className="gm-split">
      <div className="gm-lead"><h3>{front.dataSource ? "Google reads your products every day" : "Send your products to Google"}</h3>
        <p>{front.dataSource ? "New products, prices and stock reach Google at its next read. Sync again if the feed was removed in Merchant Center." : "PodStore adds a product feed to your Merchant Center account. Google reads it straight away, then once a day, so new products, prices and stock follow by themselves."}</p>
        {missing > 0 && <p className="gm-notice"><CircleAlert size={15} aria-hidden /><span>{plural(missing, "product")} {missing === 1 ? "is" : "are"} missing details Google asks for. <button type="button" className="gm-inline" onClick={goToProducts}>See what&apos;s missing</button>. PodStore can fill in most of it for you.</span></p>}
        <div className="gm-row"><button type="button" className={`action-btn ${front.dataSource ? "is-neutral" : "is-primary"}`} disabled={!!busy || !front.claimed} onClick={() => void go("sync", { storefrontId: front.id }, "Google is reading your products.")}>{busy === "sync" ? <LoaderCircle className="spin" aria-hidden /> : <RefreshCw aria-hidden />}Sync products</button></div>
      </div>
      <dl className="gm-facts"><div><dt>Sold in</dt><dd>United States</dd></div><div><dt>Language</dt><dd>English</dd></div><div><dt>Currency</dt><dd>US dollars</dd></div><div><dt>Google reads it</dt><dd>Every day</dd></div><div className="is-wide"><dt>Feed address</dt><dd><CopyBox text={front.feedUrl} label="the feed address" /></dd></div></dl>
    </div>
  );
}

const SEVERITY = { stops: "Not shown", limits: "Shown less", note: "Note", waiting: "In review" } as const;
function ReviewStep({ front, busy, act, failed }: { front: MerchantStorefront; busy: string | null; act: Act; failed: (message: string) => void }) {
  const [status, setStatus] = useState<MerchantStatus | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [shown, setShown] = useState(8);
  const load = useCallback(() => callMerchant<{ status: MerchantStatus }>("status", { storefrontId: front.id })
    .then((reply) => { setStatus(reply.status); setError(""); }, (failure: Error) => { setError(failure.message); failed(failure.message); }).finally(() => setLoading(false)), [front.id, failed]);
  useEffect(() => { void load(); }, [load]);
  const check = () => { setLoading(true); void load(); };
  const fetched = status?.fetch;
  return (
    <>
      <div className="gm-review-head">
        <div className="gm-lead"><h3>What Google says about your products</h3>
          <p>{!fetched ? "Asking Google…" : fetched.state === "none" ? "Google hasn't read your feed yet. The first read can take a while."
            : fetched.state === "running" ? "Google is reading your feed now."
              : fetched.state === "failed" ? "Google couldn't read your feed. See why below."
                : `Google last read your feed ${fetched.at ? when(fetched.at) : "recently"} and found ${plural(fetched.items, "option")}.`} Reviews can take several days, and new products stay pending until then.</p></div>
        <div className="gm-row">
          <button type="button" className="action-btn is-neutral" disabled={loading || !!busy} onClick={check}><RefreshCw className={loading ? "spin" : ""} aria-hidden />Refresh</button>
          <button type="button" className="action-btn is-primary" disabled={!!busy} onClick={() => void act("fetch", { storefrontId: front.id }, "Google was asked to read your feed again.").then((reply) => { if (reply) check(); })}>{busy === "fetch" ? <LoaderCircle className="spin" aria-hidden /> : <Clock aria-hidden />}Fetch now</button>
        </div>
      </div>
      {error && <p className="gm-notice is-bad" role="alert"><CircleAlert size={15} aria-hidden />{error}</p>}
      <dl className={`gm-tiles${status ? "" : " is-waiting"}`} aria-busy={loading}>
        <div className="is-good"><dt>Approved</dt><dd>{status?.listings.approved.toLocaleString("en-US") ?? "–"}</dd></div>
        <div className="is-wait"><dt>Pending</dt><dd>{status?.listings.pending.toLocaleString("en-US") ?? "–"}</dd></div>
        <div className="is-stop"><dt>Disapproved</dt><dd>{status?.listings.disapproved.toLocaleString("en-US") ?? "–"}</dd></div>
      </dl>
      {status && <p className="gm-fine">Each colour and size counts once, for free listings in the United States.{status.ads ? ` In Shopping ads: ${status.ads.approved} approved, ${status.ads.pending} pending, ${status.ads.disapproved} disapproved.` : ""}{status.partial ? " Your account is large, so this covers its first 5,000 products." : ""}</p>}
      {!!fetched?.problems.length && <ul className="gm-problems" aria-label="Problems reading the feed">{fetched.problems.map((problem) => <li key={problem.title}><strong>{problem.title}{problem.count > 0 && ` (${problem.count})`}</strong><p>{problem.detail}</p>{problem.docs && <Out href={problem.docs}>Google&apos;s help</Out>}</li>)}</ul>}
      {!!status?.waiting.length && <div className="gm-review-wait"><Clock size={18} aria-hidden /><div><strong>Google is checking {plural(status.waiting.length, "new product")}. There&apos;s nothing for you to do.</strong><p>Google processes the photos and reviews every new product before showing it, which usually takes up to 3 business days. They move to Approved by themselves, and anything that does need fixing will be listed here.</p>
        <ul>{status.waiting.map((product) => <li key={product.id ?? product.name}><span>{product.name}</span><small>{plural(product.options, "option")}</small><em className="gm-tag is-waiting">In review</em></li>)}</ul></div></div>}
      {status && (status.products.length ? <>
        <ul className="gm-issues">
          {status.products.slice(0, shown).map((product) => (
            <li key={product.id ?? product.name}>
              <div className="gm-issue-head"><div><strong>{product.name}</strong><small>{plural(product.options, "option")}{product.disapproved ? ` · ${product.disapproved} disapproved` : ""}{product.pending ? ` · ${product.pending} pending` : ""}</small></div>
                {product.id && product.issues.some((issue) => issue.severity !== "waiting") && <Link className="action-btn is-neutral" href={`/admin/products/${encodeURIComponent(product.id)}#google`}>Fix product</Link>}</div>
              {product.issues.length ? <ul>{product.issues.map((issue) => <li key={issue.title}><span className={`gm-tag is-${issue.severity}`}>{SEVERITY[issue.severity]}</span><div><strong>{issue.title}</strong>{issue.detail && <p>{issue.detail}</p>}{issue.fix && <p className="gm-fix">{issue.fix}</p>}{issue.docs && <Out href={issue.docs}>Google&apos;s help</Out>}</div></li>)}</ul>
                : <p className="gm-fine">Google didn&apos;t give a reason. Open the product in Merchant Center for more.</p>}
            </li>
          ))}
        </ul>
        {status.products.length > shown && <button type="button" className="action-btn is-neutral gm-more" onClick={() => setShown((n) => n + 8)}>Show more ({status.products.length - shown})</button>}
      </> : status.waiting.length ? null : status.total > 0 ? <p className="gm-notice is-ok"><Check size={15} aria-hidden />Google hasn&apos;t reported any problems.</p>
        : fetched?.state === "done" && <p className="gm-notice"><Clock size={15} aria-hidden />Google has read the feed but isn&apos;t showing its products yet. Refresh in a few minutes.</p>)}
    </>
  );
}

/** PodStore's own one-time step with Google. Only its owner sees it. */
function Registration({ ask }: { ask: (dialog: Dialog) => void }) {
  const [account, setAccount] = useState<string | null | undefined>(undefined);
  const [form, setForm] = useState({ accountId: "", email: "" });
  const [fresh, setFresh] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async (action: string, body?: Record<string, unknown>) => {
    setBusy(true);
    try { setAccount((await callMerchant<{ accountId: string | null }>(action, body)).accountId); if (action === "register") setFresh(true); }
    catch (error) { toast.error((error as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <section className="workspace-panel gm-register">
      <div className="gm-lead"><span className="eyebrow">ONLY YOU SEE THIS</span><h3>Register PodStore with Google, once</h3><p>Google&apos;s Merchant API works for merchants only after PodStore&apos;s own Google project is registered on PodStore&apos;s own Merchant Center account. Never use a merchant&apos;s account here.</p></div>
      {account ? <p className="gm-notice is-ok" role="status"><Check size={15} aria-hidden />Registered with account {account}. {fresh ? "Google can take about five minutes to apply it; until then, loading your accounts may fail." : "Nothing more to do."}</p>
        : account === undefined ? <button type="button" className="action-btn is-neutral" disabled={busy} onClick={() => void run("registration")}>{busy ? <LoaderCircle className="spin" aria-hidden /> : <RefreshCw aria-hidden />}Check registration</button>
          : <form className="gm-register-form" onSubmit={(event) => { event.preventDefault(); ask({ title: `Register PodStore on account ${form.accountId}?`, confirm: "Register PodStore", text: "This links PodStore's Google Cloud project to that Merchant Center account for every merchant. Only go ahead if the account belongs to PodStore.", run: () => void run("register", form) }); }}>
            <label><span>PodStore&apos;s Merchant Center account number</span><input inputMode="numeric" required value={form.accountId} onChange={(event) => setForm({ ...form, accountId: event.target.value })} placeholder="1234567890" /></label>
            <label><span>Email for Google&apos;s API notices</span><input type="email" required value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="you@example.com" /></label>
            <button type="submit" className="action-btn is-primary" disabled={busy}>{busy && <LoaderCircle className="spin" aria-hidden />}Register</button>
          </form>}
    </section>
  );
}
