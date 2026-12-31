"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, CircleAlert, Clock, Copy, ExternalLink, Info, Landmark, Loader2, Mail, Package, PackageCheck, Printer, RefreshCw, Send, ShoppingCart, Store, Truck } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cjApi } from "./cj-sync";
import { PrintfulOrderPanel } from "./printful-order-panel";
import { CancelOrderDialog, CopyField, DelayNoticeForm, SupplierOrderForm, TrackingForm, useCopy, type Delay, type Tracking } from "./fulfillment-actions";
import { businessDays } from "@/lib/delivery-days";
import { cash, lateMethod, STATUS_LABELS, type FulfilDelivery, type paymentBreakdown } from "@/lib/fulfil-view";
import { CJ_WALLET_URL } from "@/lib/cj-wallet-plan";
import type { CjPlan } from "@/lib/cj-orders";
import type { FulfillmentStatus } from "@/lib/database.types";
import "./fulfil-order.css";

export type FulfilOrderView = {
  id: string; ref: string; status: FulfillmentStatus; placed: string; email: string; customer: string; storefront: string | null; currency: string;
  due: { text: string; tone: "danger" | "warning" | "pending" } | null;
  items: { key: string; quantity: number; name: string; variant: string; sku: string | null; unit: number; image: string | null; printed: boolean; supplierUrl: string | null; supplierSku: string | null }[];
  address: { fields: [string, string][]; full: string; place: string };
  delivery: FulfilDelivery | null;
  payment: ReturnType<typeof paymentBreakdown>;
  notices: { key: string; text: string }[];
  delay: Delay; tracking: Tracking; trackingHref: string | null; supplierRef: string | null; cancelled: string | null;
  printful: { status: string; error: string | null; id: number | null } | null;
  /** Whether CJ can take this order. Null when nothing in it comes from CJ, or it's already past ordering. */
  cj: "ready" | "connect" | "reconnect" | null;
};

const SHOWN = 4;
const range = (min: number | null, max: number | null) => max ? `${min && min !== max ? `${min}–` : ""}${max} days` : "Not given";

/** The order's own page: what was bought and where it goes, how it ships, what the supplier charges, and every next step. */
export function FulfilOrder({ order }: { order: FulfilOrderView }) {
  const router = useRouter();
  const { id, status, currency } = order;
  const cj = order.cj === "ready", waiting = status === "needs_ordering", open = waiting || status === "ordered";
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [panel, setPanel] = useState<"supplier" | "tracking" | null>(null);
  const [addressOpen, setAddressOpen] = useState(false);
  const [delayOpen, setDelayOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const address = useCopy();

  const [plan, setPlan] = useState<CjPlan | null>(null);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [asking, setAsking] = useState<"plan" | "balance" | null>(cj ? "plan" : null);
  const [method, setMethod] = useState("");
  const [allMethods, setAllMethods] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const reviewButton = useRef<HTMLButtonElement>(null), backButton = useRef<HTMLButtonElement>(null);

  const quote = useCallback(async () => {
    try {
      const { plan: next } = await cjApi<{ plan: CjPlan }>({ action: "plan", orderId: id });
      setPlan(next); setPlanError(null); setBalanceError(null);
      // A refresh keeps the method already picked, while CJ still offers it.
      setMethod((picked) => next.methods.some((option) => option.name === picked) ? picked : next.suggested ?? "");
    } catch (error) { setPlanError((error as Error).message); } finally { setAsking(null); }
  }, [id]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set only once CJ answers
  useEffect(() => { if (cj) void quote(); }, [cj, quote]);
  const refreshQuotes = () => { setAsking("plan"); void quote(); };

  async function refreshBalance() {
    setAsking("balance");
    try {
      const { balance } = await cjApi<{ balance: number | null }>({ action: "balance" });
      setPlan((current) => current && { ...current, balance }); setBalanceError(null);
    } catch (error) { setBalanceError((error as Error).message); } finally { setAsking(null); }
  }

  async function place() {
    setPending("place"); setMessage(null);
    try {
      const placed = await cjApi<{ message: string }>({ action: "place", orderId: id, logisticName: method });
      setMessage({ text: placed.message, failed: false });
    } catch (error) { setMessage({ text: (error as Error).message, failed: true }); }
    finally { setReviewing(false); setPending(null); router.refresh(); }
  }

  async function send(action: string, fields: Record<string, unknown>, success: string) {
    setPending(action); setMessage(null);
    try {
      const response = await fetch("/api/admin/fulfillment", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId: id, expected: status, action, ...fields }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "That didn't save. Please try again.");
      setMessage({ text: success, failed: false }); setPanel(null); setDelayOpen(false);
    } catch (error) { setMessage({ text: (error as Error).message, failed: true }); }
    // Refreshed after a failure too: a 502 means the change saved but the email didn't go.
    finally { setPending(null); router.refresh(); }
  }

  const chosen = plan?.methods.find((option) => option.name === method) ?? null;
  const total = plan && chosen && plan.lines.every(line => line.unitCost !== null) ? plan.productTotal + chosen.cost : null;
  const blocking = plan?.problems.filter((problem) => !problem.startsWith("An earlier attempt")) ?? [];
  const balance = plan?.balance ?? null, shortfall = balance !== null && total !== null ? Math.max(0, total - balance) : 0;
  const canReview = !!chosen && total !== null && !blocking.length && !shortfall && !planError && !balanceError;
  const late = cj ? lateMethod(chosen, order.delivery) : null;
  const methods = plan?.methods ?? [], hidden = methods.slice(SHOWN).filter((option) => option.name !== method);
  const visible = allMethods ? methods : methods.filter((option) => !hidden.includes(option));
  const payment = order.payment, shipped = status === "shipped";
  const supplierLinks = order.items.filter((item) => item.supplierUrl && !item.printed);
  const tracking = <TrackingForm key={order.tracking.number ?? "new"} tracking={order.tracking} shipped={shipped} pending={pending === "shipped"} onSave={(fields, notify) => void send("shipped", fields, notify ? "Marked as shipped. The customer has their tracking link." : "Tracking saved.")} />;
  const resend = () => void send("resend_tracking", {}, "Tracking email sent again.");
  const toggle = (next: "supplier" | "tracking") => setPanel((current) => current === next ? null : next);

  return <div className="fo">
    <nav className="fo-crumbs" aria-label="Breadcrumb"><Link href={`/admin/fulfillment?status=${status}`}>Fulfilment</Link><span aria-hidden="true">/</span><span aria-current="page">Order details</span></nav>
    <header className="fo-head">
      <div className="fo-title">
        <h1>{waiting ? "Fulfil order" : `Order ${order.ref}`}</h1>
        {order.storefront && <span className="fo-pill is-store"><Store size={17} aria-hidden="true" />{order.storefront}</span>}
        <span className={`fo-pill is-${status}`}>{STATUS_LABELS[status]}</span>
        {order.due && <span className={`fo-pill is-${order.due.tone}`}>{order.due.text}</span>}
      </div>
      <p>{waiting && <strong>Order {order.ref}</strong>}<span>{order.placed}</span><a href={`mailto:${order.email}`}>{order.email}</a></p>
    </header>
    {message && <p role={message.failed ? "alert" : "status"} className={`fo-message ${message.failed ? "is-failed" : "is-done"}`}>{message.failed ? <CircleAlert size={18} aria-hidden="true" /> : <Check size={18} aria-hidden="true" />}{message.text}</p>}

    <div className="fo-grid">
      <div className="fo-main">
        <section className="fo-card fo-details" aria-label="What was ordered and where it goes">
          <div className="fo-bought">
            {order.items.map((item) => <div className="fo-item" key={item.key}>
              <span className="fo-thumb">{item.image ? <Image src={item.image} alt="" fill sizes="(max-width: 560px) 68px, 96px" /> : <Package size={26} aria-hidden="true" />}</span>
              <div>
                <h2>{item.quantity} × {item.name}</h2>
                {(item.variant || item.sku) && <p>{[item.variant, item.sku && `SKU ${item.sku}`].filter(Boolean).join(" · ")}</p>}
                <p>Customer item price: <b>{cash(item.unit, currency)}</b></p>
                {item.printed || (order.printful && !item.supplierUrl) ? <p className="fo-printed"><Printer size={16} aria-hidden="true" />Printed and shipped by Printful</p>
                  : item.supplierUrl ? <a href={item.supplierUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"><ExternalLink size={16} aria-hidden="true" /><span>Open supplier page{item.supplierSku ? ` · ${item.supplierSku}` : ""}</span></a>
                  : <p className="fo-missing">No supplier link saved for this variant</p>}
              </div>
            </div>)}
          </div>
          <div className="fo-ship-to">
            <h3>Ship to</h3>
            {order.address.fields.length ? <>
              <strong>{order.customer || "No name given"}</strong>
              <p>{order.address.place}</p>
              <div className="fo-address-actions">
              <button type="button" className="fo-link" aria-expanded={addressOpen} aria-controls="fo-address" onClick={() => setAddressOpen((shown) => !shown)}>{addressOpen ? "Hide full address" : "View full address"}</button>
              <button type="button" className="button secondary small" onClick={() => void address.copy(order.address.full)}>{address.state === "copied" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}Copy address</button>
              </div>
              <span role="status" className="fo-copied">{address.text}</span>
            </> : <p className="form-error">No shipping address was recorded. Contact the customer before ordering.</p>}
          </div>
          {addressOpen && <div id="fo-address" className="fo-address copy-list">
            {order.address.fields.map(([label, value]) => <CopyField key={label} label={label} value={value} />)}
            <CopyField label="Full address" value={order.address.full} />
          </div>}
          <div className="fo-facts">
            {order.delivery && <p><Truck size={18} aria-hidden="true" /><span>
              <b>{order.delivery.arrives ? `Checkout delivery estimate: ${businessDays(order.delivery.arrives)}` : "No delivery estimate was shown at checkout"}</b>
              <small>{[order.delivery.amount ? `${order.delivery.name}, ${cash(order.delivery.amount, currency)}` : /free/i.test(order.delivery.name) ? order.delivery.name : `${order.delivery.name}, free`,
                order.delivery.transit && order.delivery.processing.max > 0 && `up to ${businessDays({ min: order.delivery.processing.max, max: order.delivery.processing.max })} to prepare, then ${order.delivery.transit.min === order.delivery.transit.max ? "" : `${order.delivery.transit.min}–`}${order.delivery.transit.max} on the way`].filter(Boolean).join(" · ")}</small>
            </span></p>}
            {late && <p className="is-warning"><CircleAlert size={18} aria-hidden="true" /><span>{late}</span></p>}
            {payment && payment.tax > 0 && <p><Landmark size={18} aria-hidden="true" /><span>Sales tax collected: {cash(payment.tax, currency)}</span></p>}
            {order.notices.map((notice) => <p key={notice.key}><Clock size={18} aria-hidden="true" /><span>{notice.text}</span></p>)}
          </div>
        </section>

        {cj && <section className="fo-card fo-shipping" aria-labelledby="fo-shipping-title" aria-busy={asking === "plan"}>
          <header><div><h2 id="fo-shipping-title">Shipping method</h2><p>{plan ? plan.from === "US" ? "Ships from CJ's US warehouse" : "Ships from China" : planError ? "No quotes yet" : "Asking CJ for prices…"}</p></div>
            <button type="button" className="button secondary small" disabled={!!asking || !!pending} onClick={refreshQuotes}><RefreshCw size={16} className={asking === "plan" ? "spin" : undefined} aria-hidden="true" />Refresh quotes</button></header>
          {!plan && !planError ? <div className="fo-methods" aria-hidden="true">{[0, 1, 2, 3].map((row) => <div key={row} className="fo-method"><i className="sk fo-dot" /><i className="sk" /><i className="sk" /><i className="sk" /></div>)}</div>
            : methods.length > 0 ? <>
              <fieldset className="fo-methods">
                <legend className="sr-only">Choose how CJ ships this order</legend>
                <div className="fo-method is-head" aria-hidden="true"><span /><span>Method</span><span>Carrier estimate</span><span>Shipping cost</span></div>
                {visible.map((option) => <label key={option.name} className="fo-method">
                  <input type="radio" name="cj-method" value={option.name} checked={method === option.name} disabled={!!pending || asking === "plan"} onChange={() => setMethod(option.name)} />
                  <span>{option.name}</span>
                  <span>{range(option.minDays, option.maxDays)}{lateMethod(option, order.delivery) && <small>Later than promised</small>}</span>
                  <span>{cash(option.cost)}</span>
                </label>)}
              </fieldset>
              {hidden.length > 0 && <button type="button" className="fo-link fo-more-methods" aria-expanded={allMethods} onClick={() => setAllMethods((shown) => !shown)}><ChevronDown size={17} aria-hidden="true" />{allMethods ? "Show fewer methods" : `Show ${hidden.length} more method${hidden.length === 1 ? "" : "s"}`}</button>}
              <p className="fo-note"><Info size={16} aria-hidden="true" />Carrier transit estimates may exclude processing time.</p>
            </> : <p className="fo-note"><Info size={16} aria-hidden="true" />{planError ? "CJ's shipping methods will show here once it answers." : "CJ has no shipping methods for this order right now."}</p>}
        </section>}

        {waiting && <section className="fo-card fo-elsewhere">
          <header><div><h2>{cj ? "Already ordered elsewhere?" : "Record your supplier order"}</h2><p>{cj ? "Record the supplier reference and amount without placing another order." : "Save the supplier's reference and what you paid, or go straight to tracking."}</p></div>
            <button type="button" className="fo-link" aria-expanded={panel === "tracking"} aria-controls="fo-elsewhere" onClick={() => toggle("tracking")}>Add tracking</button>
            <button type="button" className="fo-chevron" title="Record a supplier order" aria-label="Record a supplier order" aria-expanded={panel === "supplier"} aria-controls="fo-elsewhere" onClick={() => toggle("supplier")}><ChevronDown size={20} aria-hidden="true" /></button></header>
          <div id="fo-elsewhere" hidden={!panel}>{panel === "tracking" ? tracking : panel === "supplier" ? <SupplierOrderForm pending={pending === "ordered"} onSave={(fields) => void send("ordered", fields, "Marked as ordered.")} /> : null}</div>
        </section>}
        {status === "ordered" && <section className="fo-card"><h2>Add tracking</h2><p>The order moves to Shipped when you save it.</p>{tracking}</section>}
        {shipped && <section className="fo-card fo-elsewhere">
          <header><div><h2>Tracking details</h2><p>Correct the number, carrier or link. You can email the customer again as you save.</p></div>
            <button type="button" className="fo-link" aria-expanded={panel === "tracking"} aria-controls="fo-elsewhere" onClick={() => toggle("tracking")}>Update tracking</button></header>
          <div id="fo-elsewhere" hidden={panel !== "tracking"}>{panel === "tracking" && tracking}</div>
        </section>}
      </div>

      <aside className="fo-side">
        {order.printful && <PrintfulOrderPanel orderId={id} status={order.printful.status} error={order.printful.error} printfulId={order.printful.id} />}
        {cj ? <section className="fo-card fo-estimate" aria-labelledby="fo-estimate-title" aria-busy={!!asking}>
          <h2 id="fo-estimate-title">CJ order estimate</h2>
          {plan ? <>
            <dl aria-live="polite" aria-atomic="true">
              {plan.lines.map((line) => <div key={line.variantId}><dt>{plan.lines.length === 1 ? "Item" : `${line.quantity} × ${line.name}`}{plan.lines.length > 1 && line.label ? ` · ${line.label}` : ""}
                {typeof line.stock === "number" && <small>{line.stock.toLocaleString("en-US")} in stock at CJ{line.usStock ? `, ${line.usStock.toLocaleString("en-US")} in the US` : ""}</small>}</dt><dd>{line.unitCost !== null ? cash(line.unitCost * line.quantity) : "Not known"}</dd></div>)}
              <div><dt>Shipping</dt><dd>{chosen ? cash(chosen.cost) : "Not known"}</dd></div>
              <div className="is-total"><dt>Estimated supplier total</dt><dd>{total !== null ? cash(total) : "Not known"}</dd></div>
            </dl>
            <p className="fo-note"><Info size={16} aria-hidden="true" />Taxes and other fees, if applicable, are not confirmed.</p>
            {!plan.sandbox && <dl className="fo-wallet">
              <div><dt>CJ wallet balance</dt><dd>{balance !== null ? cash(balance) : "CJ didn't say"}</dd></div>
              {shortfall > 0 && <div className="is-short"><dt>Funding shortfall</dt><dd>{cash(shortfall)}</dd></div>}
            </dl>}
            {shortfall > 0 && <div className="fo-alert"><CircleAlert size={22} aria-hidden="true" /><p><strong>Insufficient wallet balance</strong>Add funds to CJ, then refresh your balance.</p></div>}
          </> : !planError && <div className="fo-waiting" aria-hidden="true"><i className="sk" /><i className="sk" /><i className="sk" /><i className="sk" /></div>}
          {plan?.problems.map((problem) => <p key={problem} className="form-error">{problem}</p>)}
          {planError && <p className="form-error" role="alert">{planError}{plan && " Refresh quotes before reviewing this order."}</p>}
          {balanceError && <p className="form-error" role="alert">{balanceError} Refresh the balance before reviewing this order.</p>}
          <div className="fo-buttons">
            {plan && !plan.sandbox && <>
              <a className={`button ${shortfall > 0 ? "primary" : "secondary"}`} href={CJ_WALLET_URL} target="_blank" rel="noopener noreferrer">Open CJ wallet<ExternalLink size={17} aria-hidden="true" /></a>
              <button type="button" className="button secondary" disabled={!!asking || !!pending} onClick={() => void refreshBalance()}><RefreshCw size={17} className={asking === "balance" ? "spin" : undefined} aria-hidden="true" />Refresh balance</button>
            </>}
            {!plan && planError && <button type="button" className="button secondary" disabled={!!asking} onClick={refreshQuotes}><RefreshCw size={17} className={asking ? "spin" : undefined} aria-hidden="true" />Ask CJ again</button>}
            <button type="button" ref={reviewButton} className="button primary" disabled={!!pending || !!asking || !canReview} onClick={() => setReviewing(true)}>Review CJ order</button>
          </div>
          <p className="fo-note"><Info size={16} aria-hidden="true" />{plan?.sandbox ? "This is a test environment: CJ makes a sandbox order that's never paid or shipped."
            : canReview ? "Nothing is paid until you confirm on the next step."
              : "Payment is unavailable until funds and the final quote are confirmed."}</p>
        </section> : <section className="fo-card fo-next">
          {waiting && <><h2>{order.printful && !supplierLinks.length ? "Made by Printful" : "Order from your supplier"}</h2>
            {order.cj && <div className="fo-alert"><CircleAlert size={22} aria-hidden="true" /><p><strong>{order.cj === "reconnect" ? "CJ stopped accepting your key" : "Order this from CJ here"}</strong><Link href="/admin/connections#cj">{order.cj === "reconnect" ? "Connect CJ again" : "Connect your CJ account"}</Link></p></div>}
            {supplierLinks.length > 0 ? <><p>Buy it on the supplier&apos;s page and send it to the customer&apos;s address, then record it here.</p>
              <div className="fo-buttons">{supplierLinks.map((item) => <a key={item.key} className="button primary" href={item.supplierUrl!} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{supplierLinks.length > 1 ? item.name : "Open supplier page"}<ExternalLink size={17} aria-hidden="true" /></a>)}
                <button type="button" className="button secondary" onClick={() => setPanel("supplier")}>I&apos;ve ordered it</button></div></>
              : order.printful ? <p>Printful makes and ships this one. Tracking arrives by itself.</p>
                : <><p>No supplier page is saved for this product. Order it your usual way, then record it here.</p><div className="fo-buttons"><button type="button" className="button primary" onClick={() => setPanel("supplier")}>I&apos;ve ordered it</button></div></>}</>}
          {status === "ordered" && <><h2>Waiting for tracking</h2><p>{order.supplierRef ? <>Supplier order <b>{order.supplierRef}</b>.</> : "No supplier order number was saved."} CJ and Printful orders get their tracking by themselves.</p></>}
          {(shipped || status === "delivered") && <><h2>{shipped ? "On its way" : "Delivered"}</h2>
            {order.trackingHref ? <p><a href={order.trackingHref} target="_blank" rel="noopener noreferrer">{order.tracking.carrier ? `${order.tracking.carrier} ` : ""}{order.tracking.number}</a><br />{order.tracking.emailed ? "The customer has been emailed." : "The customer hasn't been emailed yet."}</p> : <p>No tracking number was saved.</p>}
            {order.supplierRef && <p>Supplier order <b>{order.supplierRef}</b></p>}
            <div className="fo-buttons">
              {shipped && <button type="button" className="button primary" disabled={!!pending} onClick={() => void send("delivered", {}, "Marked as delivered.")}><PackageCheck size={17} aria-hidden="true" />{pending === "delivered" ? "Saving…" : "Mark as delivered"}</button>}
              {order.tracking.number && <button type="button" className="button secondary" disabled={!!pending} onClick={resend}><Send size={17} aria-hidden="true" />{pending === "resend_tracking" ? "Sending…" : "Resend tracking email"}</button>}
            </div></>}
          {status === "cancelled" && <><h2>Cancelled</h2><p>{order.cancelled} {payment?.total === 0 ? payment.giftCard ? "No card payment was taken. A gift card paid for it." : "They paid nothing, so there was nothing to refund."
            : payment?.refunded != null ? `Refunded ${cash(payment.refunded, currency)}.` : "Not refunded: refund the payment in your Stripe dashboard if you haven't already."}</p>
            {order.supplierRef && <p>Supplier order <b>{order.supplierRef}</b></p>}</>}
        </section>}
        {payment && <details className="fo-card fo-paid" open={!cj}>
          <summary><span>Customer paid</span><b>{cash(payment.total, currency)}</b><ChevronDown size={17} aria-hidden="true" /></summary>
          <dl>
            <div><dt>Items</dt><dd>{cash(payment.goods, currency)}</dd></div>
            {payment.discount > 0 && <div><dt>Discount{payment.code ? ` (${payment.code})` : ""}</dt><dd>−{cash(payment.discount, currency)}</dd></div>}
            {payment.giftCard > 0 && <div><dt>Paid by gift card</dt><dd>−{cash(payment.giftCard, currency)}</dd></div>}
            <div><dt>Delivery</dt><dd>{payment.shipping ? cash(payment.shipping, currency) : "Free"}</dd></div>
            {payment.tax > 0 && <div><dt>Sales tax</dt><dd>{cash(payment.tax, currency)}</dd></div>}
            {payment.refunded !== null && payment.refunded > 0 && <div><dt>Refunded</dt><dd>−{cash(payment.refunded, currency)}</dd></div>}
            {payment.supplier !== null && <div><dt>You paid the supplier</dt><dd>{cash(payment.supplier, "usd")}</dd></div>}
          </dl>
        </details>}
      </aside>
    </div>

    <footer className="fo-foot">
      <DropdownMenu>
        <DropdownMenuTrigger ref={moreButton} className="button secondary small" disabled={!!pending}>More actions<ChevronDown size={16} aria-hidden="true" /></DropdownMenuTrigger>
        <DropdownMenuContent className="fo-menu">
          <DropdownMenuItem onClick={() => router.push(`/admin/orders?order=${id}`)}>Open in Orders</DropdownMenuItem>
          <DropdownMenuItem onClick={() => { window.location.href = `mailto:${order.email}?subject=${encodeURIComponent(`Your order ${order.ref}`)}`; }}>Email the customer</DropdownMenuItem>
          {order.tracking.number && (shipped || status === "delivered") && <DropdownMenuItem onClick={resend}>Resend tracking email</DropdownMenuItem>}
          {open && <DropdownMenuItem className="is-danger" onClick={() => setCancelling(true)}>Cancel order…</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
      {open && <button type="button" className="fo-link" aria-expanded={delayOpen} aria-controls="fo-delay" onClick={() => setDelayOpen((shown) => !shown)}><Mail size={18} aria-hidden="true" />{order.notices.length ? "Send another delay notice" : "Send delay notice"}</button>}
      {open && <span className="fo-placed">{status === "ordered" ? order.supplierRef ? `Supplier order ${order.supplierRef}` : "Ordered from your supplier." : order.supplierRef ? "A CJ order was started. Check your CJ orders." : "No supplier order has been placed."}</span>}
    </footer>
    {delayOpen && open && <section id="fo-delay" className="fo-card fo-delay"><h2>Send a delay notice</h2><p>Running late? The customer gets a new date and a link to cancel for a full refund.</p>
      <DelayNoticeForm delay={order.delay} pending={pending === "delay_notice"} onSend={(fields) => void send("delay_notice", fields, "Delay notice sent. The customer has a new date and a link to cancel.")} /></section>}

    <CancelOrderDialog open={cancelling} onOpenChange={setCancelling} orderRef={order.ref} customer={order.customer} total={payment ? cash(payment.total, currency) : null}
      giftCard={payment?.giftCard ? cash(payment.giftCard, currency) : null} free={payment?.total === 0}
      pending={pending === "cancelled"} returnFocus={moreButton}
      onConfirm={async (refund) => { await send("cancelled", { refund }, refund ? payment?.total === 0 && !payment.giftCard ? "Order cancelled. The customer has been emailed." : "Cancelled and refunded. The customer has been emailed."
        : payment?.total === 0 ? "Order cancelled." : "Order cancelled. Remember to refund it in Stripe."); setCancelling(false); }} />
    <AlertDialog open={reviewing} onOpenChange={(next) => { if (!pending) setReviewing(next); }}>
      <AlertDialogContent className="confirm-dialog" initialFocus={backButton} finalFocus={reviewButton}>
        <div className="confirm-dialog-icon" aria-hidden="true"><ShoppingCart size={22} /></div>
        <AlertDialogHeader>
          <AlertDialogTitle>{plan?.sandbox ? `Place a sandbox order for ${order.ref}?` : `Order ${order.ref} from CJ?`}</AlertDialogTitle>
          <AlertDialogDescription>{plan?.sandbox
            ? "This is a test environment, so CJ creates a sandbox order that's never paid or shipped."
            : `CJ ships it with ${chosen?.name ?? "the chosen method"} and takes about ${total !== null ? cash(total) : "the total"} from your CJ balance. The order moves to Ordered and you'll get tracking from CJ.`}{late ? ` ${late}` : ""}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel ref={backButton} className="button secondary" disabled={!!pending}>Not yet</AlertDialogCancel>
          <AlertDialogAction type="button" className="button primary" disabled={!!pending || !!asking || !canReview} onClick={() => void place()}>
            {pending === "place" ? <Loader2 className="spin" size={15} /> : <ShoppingCart size={15} />}{pending === "place" ? "Placing…" : plan?.sandbox ? "Place sandbox order" : "Place and pay"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}
