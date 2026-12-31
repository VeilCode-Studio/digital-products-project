"use client";
import { ReviewPicker, useUsableReviews } from "@/components/review-picker";
import { ReviewBy, ReviewWords } from "@/components/placed-review";
import { placeReview, type ReviewRef, type UsableReview } from "@/lib/review-refs";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Details, MoreActions } from "./marketing-actions";
import { ChartColumn, Monitor, Smartphone, TriangleAlert, Download, ImageOff, Mail, Package, Pencil, Send, Store, UserRound } from "lucide-react";
import { formatMoney } from "@/lib/store-config";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { RecordList, StateChip } from "@/components/record-list";
import { CAMPAIGN_STATES, type RecordFacts, type RecordView, type SortLabels } from "@/lib/record-list";
import type { EmailCampaign } from "@/lib/database.types";
import {
  brandName, AUDIENCE_LISTS, LIST_LABELS, STANDALONE, audienceCount, brandCount, describeAudience, listCount,
  type Audience, type AudienceList, type AudienceSummary,
} from "@/lib/audience-lists";

async function call(body: Record<string, unknown>) {
  const response = await fetch("/api/admin/campaigns", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}
const when = (value: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
const ALL_LISTS: AudienceList[] = [...AUDIENCE_LISTS];
const blank = {
  id: "", subject: "", body: "", buttonLabel: "", buttonUrl: "", productIds: [] as string[],
  lists: ALL_LISTS, buyersOnly: false,
  /** Storefront brands to keep to; empty is every brand. */
  brands: [] as string[],
  /** Until the owner picks lists themselves, they follow the products being showcased. */
  listsChosen: false,
  /** A buyer's published review shown in the email. */
  review: null as ReviewRef | null,
};
const draftOf = (c: EmailCampaign): typeof blank => ({
  id: c.id, subject: c.subject, body: c.body, buttonLabel: c.button_label ?? "", buttonUrl: c.button_url ?? "", productIds: c.product_ids ?? [],
  lists: c.audience?.lists ?? ALL_LISTS, buyersOnly: c.audience?.buyersOnly ?? false, brands: c.audience?.brands ?? [], listsChosen: true, review: c.review ?? null,
});
export type PickableProduct = {
  id: string; name: string; price: number | null; currency: string; image: string | null; kind?: "digital" | "physical";
  /** Its storefront, or "standalone" for the workspace's own shop. */
  brand?: string;
};
const LIST_ICONS = { digital: Download, physical: Package, other: UserRound } as const;
const LIST_HINTS: Record<AudienceList, string> = {
  digital: "Free downloads, digital storefronts, and anyone who bought or bagged a digital product.",
  physical: "Storefronts of shipped products, and anyone who bought or bagged one.",
  other: "Added by hand, or signed up before buying or picking anything.",
};
const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
const audienceOf = (d: { lists: AudienceList[]; buyersOnly: boolean; brands: string[] }): Audience | null =>
  d.lists.length === ALL_LISTS.length && !d.buyersOnly && !d.brands.length
    ? null : { lists: d.lists, buyersOnly: d.buyersOnly, ...(d.brands.length ? { brands: d.brands } : {}) };
const SHOWCASE_MAX = 3;
const STATUS_LABELS: Record<string, string> = { draft: "Draft", sending: "Partly sent", sent: "Sent" };

const stateOf = (c: EmailCampaign) => STATUS_LABELS[c.status] ?? c.status;
const facts = (c: EmailCampaign): RecordFacts => ({
  state: stateOf(c), name: c.subject, text: [c.body], storefrontId: c.audience?.brands?.length ? c.audience.brands : null,
  createdAt: c.updated_at ?? c.created_at, endsAt: null, orders: c.sent_count, revenue: 0, currency: null,
});
const SORT_LABELS: SortLabels = { newest: "Newest first", oldest: "Oldest first", orders: "Most people reached", name: "Subject A to Z" };

/** How far a campaign got: who it reached out of everyone it was meant for, as a bar. */
function Reached({ campaign: c }: { campaign: EmailCampaign }) {
  if (c.status === "draft") return <span className="campaign-reach is-empty">Not sent yet</span>;
  const total = Math.max(c.recipients, c.sent_count);
  const share = total ? Math.round((c.sent_count / total) * 100) : 0;
  const left = total - c.sent_count;
  return <div className="campaign-reach" aria-label={`Reached ${c.sent_count} of ${people(total)}`}>
    <span className="campaign-reach-figure"><strong>{c.sent_count}</strong>{" "}<span>/ {people(total)}</span></span>
    <span className="campaign-reach-bar" aria-hidden="true"><span style={{ width: `${share}%` }} /></span>
    <small>{left > 0 ? `${share}% · ${left} still to send` : total ? "Everyone on the list" : "Nobody to send to"}</small>
  </div>;
}

/** The Email campaigns page (/admin/campaigns): write an email, check it in your inbox, send it to your list. */
export function CampaignsView({ campaigns, audience: summary, ownerEmail, products = [], sending = { live: false, ready: [] }, initialProduct, editId, view }: {
  /** What the list of emails starts with, from the address. */
  view: RecordView;
  campaigns: EmailCampaign[]; audience: AudienceSummary; ownerEmail: string | null;
  /** Live products the owner can showcase in an email. */
  products?: PickableProduct[];
  /** Once shops send from their own domains (`live`), the ones that have a working address. */
  sending?: { live: boolean; ready: string[]; addresses?: Record<string, {name:string; address:string}> };
  /** A draft chosen elsewhere (?edit=), such as a sale's. */
  editId?: string;
  /** A product chosen elsewhere (?product=): its draft opens, or a new email starts with it showcased. */
  initialProduct?: string;
}) {
  const router = useRouter();
  // With one brand there is nothing to choose between, so the brand row stays out of the way.
  const multiBrand = summary.brands.length > 1;
  const [draft, setDraft] = useState(() => {
    const wanted = campaigns.find((c) => c.id === editId && c.status === "draft");
    if (wanted) return draftOf(wanted);
    const product = products.find((p) => p.id === initialProduct);
    if (!product) return blank;
    const waiting = campaigns.find((c) => c.status === "draft" && c.product_ids?.includes(product.id));
    if (waiting) return draftOf(waiting);
    return { ...blank, productIds: [product.id], ...(product.kind ? { lists: [product.kind] as AudienceList[] } : {}), ...(multiBrand && product.brand ? { brands: [product.brand] } : {}) };
  });
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<{ kind: "send" | "delete"; campaign: EmailCampaign } | null>(null);
  const set = (patch: Partial<typeof blank>) => setDraft((d) => ({ ...d, ...patch }));
  const togglePick = (id: string) => setDraft((d) => {
    const productIds = d.productIds.includes(id) ? d.productIds.filter((x) => x !== id) : d.productIds.length < SHOWCASE_MAX ? [...d.productIds, id] : d.productIds;
    if (d.listsChosen) return { ...d, productIds };
    // Showcasing a brand's digital products suggests that brand's digital list; the owner can still change it.
    const picked = productIds.map((pid) => products.find((p) => p.id === pid)).filter((p): p is PickableProduct => !!p);
    const kinds = new Set(picked.map((p) => p.kind).filter(Boolean));
    const lists = kinds.size ? ALL_LISTS.filter((list) => kinds.has(list as "digital" | "physical")) : ALL_LISTS;
    const brands = multiBrand ? [...new Set(picked.map((p) => p.brand).filter((b): b is string => !!b))] : [];
    return { ...d, productIds, lists, brands };
  });
  const toggleBrand = (brand: string | null) => setDraft((d) => ({
    ...d, listsChosen: true,
    brands: brand === null ? [] : d.brands.includes(brand) ? d.brands.filter((b) => b !== brand) : [...d.brands, brand],
  }));
  const toggleList = (list: AudienceList) => setDraft((d) => {
    const lists = d.lists.includes(list) ? d.lists.filter((x) => x !== list) : ALL_LISTS.filter((x) => x === list || d.lists.includes(x));
    return lists.length ? { ...d, lists, listsChosen: true } : d;
  });
  const audience = audienceCount(summary, audienceOf(draft));
  // The one store this email is from; a review only fits that store's own products.
  const reviewShop = draft.brands.length === 1 ? draft.brands[0] : !draft.brands.length && !multiBrand ? summary.brands[0]?.id : undefined;
  const usable = useUsableReviews();
  const fits = (r: UsableReview) => (r.storefrontId ?? STANDALONE) === reviewShop;
  const review = draft.review && placeReview(draft.review, usable.reviews?.find((r) => r.id === draft.review!.id && fits(r)));
  const [composing, setComposing] = useState(!!draft.id || !!draft.productIds.length);
  const [mobile, setMobile] = useState(false);
  const [report, setReport] = useState<EmailCampaign | null>(null);
  const [productSearch, setProductSearch] = useState("");
  const [saved, setSaved] = useState(draft.id ? draft : null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved ?? blank);
  const names = (ids?: string[]) => ids?.length ? ids.map(id => brandName(summary.brands,id)).join(", ") : "All stores";
  const saleDraft = campaigns.some(c => c.id === draft.id && c.sale_id);
  const sender = draft.brands.length === 1 ? sending.addresses?.[draft.brands[0]] : undefined;
  const [discard, setDiscard] = useState(false);
  const leave = () => {
    setDiscard(false);
    setComposing(false);
    if (editId || initialProduct) router.replace("/admin/campaigns");
  };
  const overlap = draft.lists.includes("digital") && draft.lists.includes("physical")
    ? audienceCount(summary, {...audienceOf(draft), lists:["digital"], buyersOnly:draft.buyersOnly})
      + audienceCount(summary, {...audienceOf(draft), lists:["physical"], buyersOnly:draft.buyersOnly})
      - audienceCount(summary, {...audienceOf(draft), lists:["digital","physical"], buyersOnly:draft.buyersOnly})
    : 0;
  const unready = sending.live ? summary.brands.filter((brand) => !sending.ready.includes(brand.id)) : [];
  const ready = draft.subject.trim() && draft.body.trim();

  /** Saves the draft and returns it, so test and send always use what's on screen. */
  const save = async (quiet = false) => {
    setError("");
    const { campaign } = await call({
      action: "save", id: draft.id || undefined, subject: draft.subject, body: draft.body, buttonLabel: draft.buttonLabel, buttonUrl: draft.buttonUrl,
      productIds: draft.productIds, audience: audienceOf(draft), review: draft.review,
    });
    set({ id: campaign.id });
    setSaved({...draft, id:campaign.id});
    if (!quiet) toast.success("Draft saved");
    router.refresh();
    return campaign as EmailCampaign;
  };
  const run = async (name: string, task: () => Promise<void>) => {
    setPending(name);
    try { await task(); } catch (failure) { setError((failure as Error).message); toast.error((failure as Error).message); }
    setPending(null);
  };
  const test = () => run("test", async () => {
    const campaign = await save(true);
    await call({ action: "test", id: campaign.id });
    toast.success("Test sent", { description: ownerEmail ? `Check ${ownerEmail}.` : undefined });
  });
  const send = (campaign: EmailCampaign) => run(`send-${campaign.id}`, async () => {
    const result = await call({ action: "send", id: campaign.id });
    if (result.held) toast.warning(`${result.sentNow} sent, ${result.remaining} still to go`, { description: result.held });
    else if (result.remaining) toast.success(`${result.sentNow} sent`, { description: `${result.remaining} still to go. Press Continue sending to reach them.` });
    else toast.success("Campaign sent", { description: `${result.total} ${result.total === 1 ? "person has" : "people have"} it.` });
    if (campaign.id === draft.id) { setDraft(blank); setSaved(null); setComposing(false); }
    router.refresh();
  });
  const remove = (campaign: EmailCampaign) => run(`delete-${campaign.id}`, async () => {
    await call({ action: "delete", id: campaign.id });
    if (campaign.id === draft.id) { setDraft(blank); setSaved(null); setComposing(false); }
    toast.success("Draft deleted");
    router.refresh();
  });
  const edit = (c?: EmailCampaign) => {
    const next = c ? draftOf(c) : blank;
    setDraft(next); setSaved(next); setError(""); setProductSearch(""); setComposing(true);
    window.scrollTo(0,0);
  };

  return <>
    {!composing && <div className="admin-page-heading mk-head">
      <div><h1>Email campaigns</h1><p>Create emails and manage campaigns across your stores.</p></div>
      <button className="button primary" onClick={() => edit()}><Send size={17}/>Create campaign</button>
    </div>}
    {sending.live && (!sending.ready.length || !!unready.length) && <div className="mk-warning">
      <TriangleAlert size={19}/><strong>{unready.length ? unready.length + (unready.length === 1 ? " store needs" : " stores need") : "Complete"} sender setup</strong>
      <Link href="/admin/email-sender">Review senders</Link>
    </div>}
    {composing && <>
    <button className="mk-link" onClick={() => dirty ? setDiscard(true) : leave()} disabled={!!pending}>← Campaigns</button>
    <div className="admin-page-heading mk-head"><h1>{draft.id ? "Edit campaign" : "New campaign"}</h1>
      <span>{dirty ? "Unsaved changes" : saved ? "✓ Saved" : "Draft"}</span></div>
    <div className="mk-compose">
    <section id="campaign-editor" className="workspace-panel form-panel sl-create" aria-label="Campaign editor">
      <div className="sl-grid">
        <fieldset className="sl-field sl-wide campaign-lists">
          <legend className="sl-label">Store and audience</legend>
          <div className="mk-from"><div><strong>From</strong><br/>{sender ? sender.name + " · " + sender.address : draft.brands.length === 1 ? names(draft.brands) : "Based on the recipient’s store"}</div><Link href="/admin/email-sender">Email senders</Link></div>
          {multiBrand && !saleDraft && (
            <div className="campaign-brands" role="group" aria-label="Brands">
              <button type="button" className="campaign-brand" aria-pressed={!draft.brands.length} onClick={() => toggleBrand(null)}>
                All brands <small>{summary.total}</small>
              </button>
              {summary.brands.map((brand) => (
                <button key={brand.id} type="button" className="campaign-brand" aria-pressed={draft.brands.includes(brand.id)} onClick={() => toggleBrand(brand.id)}
                  title={brand.id === STANDALONE ? "Products sold outside any storefront" : `Signed up on, bought from or bagged at ${brand.name}`}>
                  <Store size={14} aria-hidden="true" />{brand.name} <small>{brandCount(summary, brand.id)}</small>
                </button>
              ))}
            </div>
          )}
          <div className="campaign-list-options">
            {ALL_LISTS.map((list) => {
              const Icon = LIST_ICONS[list];
              const on = draft.lists.includes(list);
              return (
                <button key={list} type="button" className="campaign-list" aria-pressed={on} onClick={() => toggleList(list)}
                  title={on && draft.lists.length === 1 ? "Keep at least one list" : LIST_HINTS[list]}>
                  <span className="campaign-list-icon"><Icon size={17} aria-hidden="true" /></span>
                  <span className="campaign-list-copy"><strong>{LIST_LABELS[list]}</strong><small>{people(listCount(summary, list, draft.brands))}</small></span>
                </button>
              );
            })}
          </div>
          <label className="campaign-buyers">
            <input type="checkbox" checked={draft.buyersOnly} onChange={(e) => set({ buyersOnly: e.target.checked, listsChosen: true })} />
            <span>Customers only</span>
          </label>
          <small className="sl-hint" aria-live="polite">
            <strong>{audience + overlap} segment matches · {overlap} duplicates removed · {audience} unique contacts</strong> · Eligibility and sender readiness checked before sending.
            {draft.brands.length === 1 && draft.brands[0] !== STANDALONE && ` It comes from ${summary.brands.find((b) => b.id === draft.brands[0])?.name ?? "that brand"}.`}
            {!draft.listsChosen && draft.productIds.length > 0 && " Lists follow the products you showcase until you pick your own."}
          </small>
        </fieldset>
        <label className="sl-field sl-wide">
          <span className="sl-label">Subject</span>
          <input value={draft.subject} onChange={(e) => set({ subject: e.target.value })} maxLength={150} placeholder="Our new serum is here" />
        </label>
        <label className="sl-field sl-wide">
          <span className="sl-label">Email body</span>
          <textarea className="campaign-body" value={draft.body} onChange={(e) => set({ body: e.target.value })} maxLength={10000} rows={6} placeholder={"Hi there,\n\nWe've just launched something we think you'll love…"} />
        </label>
        {products.length > 0 && (
          <details className="sl-wide mk-products">
            <summary id="campaign-products-label">Featured products · {draft.productIds.length} / {SHOWCASE_MAX}</summary>
            <input type="search" aria-label="Search products" value={productSearch} onChange={e => setProductSearch(e.target.value)} placeholder="Search products"/>
            <div className="campaign-products" role="group" aria-labelledby="campaign-products-label">
              {products.filter(p => p.name.toLowerCase().includes(productSearch.toLowerCase()) || draft.productIds.includes(p.id)).map((p) => {
                const at = draft.productIds.indexOf(p.id);
                const full = at < 0 && draft.productIds.length >= SHOWCASE_MAX;
                return (
                  <button key={p.id} type="button" className="campaign-product" aria-pressed={at >= 0} disabled={full} onClick={() => togglePick(p.id)}>
                    <span className="campaign-product-thumb">
                      {/* eslint-disable-next-line @next/next/no-img-element -- small admin thumbnail from the store's own media */}
                      {p.image ? <img src={p.image} alt="" /> : <ImageOff size={18} aria-hidden="true" />}
                    </span>
                    <span className="campaign-product-copy">
                      <strong>{p.name}</strong>
                      <small>{p.price != null ? formatMoney(p.price, p.currency) : "No price yet"}</small>
                    </span>
                    {at >= 0 && <span className="campaign-product-order" aria-hidden="true">{at + 1}</span>}
                  </button>
                );
              })}
            </div>
            <small className="sl-hint">Each one appears in the email with its photo, price and a Shop now button, in the order you pick them.</small>
          </details>
        )}
        <div className="sl-wide campaign-review">
          {reviewShop || draft.review ? <ReviewPicker usable={usable} allowed={fits} value={draft.review} onChange={(review) => set({ review })} />
            : <small className="sl-hint">To show a buyer&apos;s review, choose one store above. A review only goes out from the store that sells the product.</small>}
        </div>
        <details className="sl-wide mk-products"><summary>Call to action</summary>
        <label className="sl-field">
          <span className="sl-label">Button text <span className="optional">optional</span></span>
          <input value={draft.buttonLabel} onChange={(e) => set({ buttonLabel: e.target.value })} maxLength={40} placeholder="Shop now" />
        </label>
        <label className="sl-field">
          <span className="sl-label">Button link <span className="optional">optional</span></span>
          <input type="url" readOnly={saleDraft} value={draft.buttonUrl} onChange={(e) => set({ buttonUrl: e.target.value })} maxLength={500} placeholder="https://" />
        </label>
        </details>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
    <aside className="mk-preview">
      <div className="mk-buttons"><strong>Live preview</strong>
        <button className="mk-link" aria-pressed={!mobile} onClick={() => setMobile(false)}><Monitor size={15}/>Desktop</button>
        <button className="mk-link" aria-pressed={mobile} onClick={() => setMobile(true)}><Smartphone size={15}/>Mobile</button>
      </div>
      <article className={mobile ? "mk-phone" : ""}>
        <header>{sender ? sender.name : draft.brands.length === 1 ? names(draft.brands) : "Sender varies by recipient"}</header>
        <h2>{draft.subject || "Your subject line"}</h2>
        <p>{draft.body || "Your email will appear here."}</p>
        {draft.productIds.map(id => {
          const p = products.find(product => product.id === id);
          return p ? <div className="mk-feature" key={id}>
            {/* eslint-disable-next-line @next/next/no-img-element -- mirrors the campaign product thumbnail */}
            {p.image && <img alt="" src={p.image}/>}<strong>{p.name}</strong>{p.price != null && formatMoney(p.price,p.currency)}
          </div> : <p key={id}>Product unavailable</p>;
        })}
        {review && <figure className="mk-review"><ReviewWords review={review}/><figcaption><ReviewBy review={review}/></figcaption></figure>}
        {draft.buttonLabel && draft.buttonUrl && <span className="button primary">{draft.buttonLabel}</span>}
        <footer>Unsubscribe</footer>
      </article>
    </aside>
    </div>
      <div className="campaign-actions mk-buttons">
        <button type="button" className="button secondary" disabled={!ready || !!pending} onClick={() => run("save", async () => { await save(); })}>{pending === "save" ? "Saving…" : "Save draft"}</button>
        <button type="button" className="button secondary" disabled={!ready || !!pending} onClick={test}><Mail size={15} />{pending === "test" ? "Sending test…" : "Send test"}</button>
        <button type="button" className="button primary" disabled={!ready || !!pending || !audience} onClick={() => run("prepare", async () => { const campaign = await save(true); setConfirm({ kind: "send", campaign }); })}>
          <Send size={15} />Review campaign
        </button>
      </div>
    </>}

    <section hidden={composing} className="workspace-panel mk-panel mk-campaigns">
      {campaigns.length ? <RecordList rows={campaigns} facts={facts} states={CAMPAIGN_STATES} always={["Draft","Sent"]} stores={summary.brands} initial={view} noun={{ one: "campaign", many: "campaigns" }} searchLabel="Search campaigns" sorts={SORT_LABELS}>
        {(rows) => <div className="table-scroll"><table className="sl-table rl-table is-stacked">
          <thead><tr><th>Campaign</th><th>Store</th><th>Status</th><th>Audience</th><th>Updated</th><th>Action</th></tr></thead>
          <tbody>{rows.map(c => <tr key={c.id}>
            <td><strong>{c.subject}</strong>{c.sale_id && <small><Link href={`/admin/discounts/sale/${c.sale_id}`}>Part of a sale</Link></small>}</td>
            <td data-label="Store">{names(c.audience?.brands)}</td>
            <td className="is-state"><StateChip state={stateOf(c)}/></td>
            <td data-label="Audience">{c.status === "draft" ? <><strong>{audienceCount(summary,c.audience ?? null)} matched</strong><small>Eligibility checked before send</small></> : <strong>{c.sent_count} recipients</strong>}</td>
            <td data-label="Updated">{when(c.updated_at ?? c.created_at).split(",")[0]}</td>
            <td className="sl-actions">
              {c.status === "draft" && <>
                <button className="button secondary small action-edit" onClick={() => edit(c)}><Pencil size={14}/>Edit</button>
                <MoreActions name={c.subject} items={{"Delete draft": () => setConfirm({kind:"delete",campaign:c})}}/>
              </>}
              {c.status === "sent" && <button className="button secondary small action-edit" onClick={() => setReport(c)}><ChartColumn size={15}/>View report</button>}
              {c.status === "sending" && <button type="button" className="button primary small" disabled={!!pending} onClick={() => send(c)}>{pending === `send-${c.id}` ? "Sending…" : "Continue sending"}</button>}
            </td>
          </tr>)}</tbody>
        </table></div>}
      </RecordList>
        : <div className="empty-state"><Mail size={28} /><h3>Your first email starts here.</h3><p>Tell your subscribers about a launch, a restock or a sale.</p></div>}
    </section>

    <AlertDialog open={discard} onOpenChange={setDiscard}>
      <AlertDialogContent className="confirm-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>Discard unsaved changes?</AlertDialogTitle>
          <AlertDialogDescription>Changes since your last save will be lost.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="button secondary">Keep editing</AlertDialogCancel>
          <AlertDialogAction className="button danger" onClick={leave}>Discard changes</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    {report && <Details title="Campaign report" close={() => setReport(null)}>
      <h3>{report.subject}</h3><p>{describeAudience(report.audience ?? null,summary.brands)}</p>
      {report.sent_at && <p>Sent {when(report.sent_at)}</p>}
      <Reached campaign={report}/><p>{report.body}</p>
    </Details>}
    <AlertDialog open={!!confirm} onOpenChange={(open) => !open && setConfirm(null)}>
      <AlertDialogContent className="confirm-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{confirm?.kind === "send" ? `Review ${audienceCount(summary, confirm.campaign.audience ?? null)} matches` : "Delete this draft?"}</AlertDialogTitle>
          <AlertDialogDescription>
            {confirm?.kind === "send"
              ? `"${confirm.campaign.subject}" goes out now to ${describeAudience(confirm.campaign.audience ?? null, summary.brands).replace(/^Everyone$/, "everyone")} and can't be unsent. Send yourself a test first if you haven't.`
              : `"${confirm?.campaign.subject}" will be removed. This can't be undone.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="button secondary">Cancel</AlertDialogCancel>
          <AlertDialogAction
            className={`button ${confirm?.kind === "delete" ? "danger" : "primary"}`}
            onClick={() => {
              if (!confirm) return;
              if (confirm.kind === "send") void send(confirm.campaign);
              else void remove(confirm.campaign);
              setConfirm(null);
            }}
          >
            {confirm?.kind === "send" ? "Send now" : "Delete draft"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
