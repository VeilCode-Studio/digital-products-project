"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { AtSign, Download, ImageOff, Mail, Package, Pencil, Send, Store, Trash2, UserRound, Users } from "lucide-react";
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
  AUDIENCE_LISTS, LIST_LABELS, STANDALONE, audienceCount, brandCount, describeAudience, listCount, overlapCount,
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
};
const draftOf = (c: EmailCampaign): typeof blank => ({
  id: c.id, subject: c.subject, body: c.body, buttonLabel: c.button_label ?? "", buttonUrl: c.button_url ?? "", productIds: c.product_ids ?? [],
  lists: c.audience?.lists ?? ALL_LISTS, buyersOnly: c.audience?.buyersOnly ?? false, brands: c.audience?.brands ?? [], listsChosen: true,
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
  createdAt: c.created_at, endsAt: null, orders: c.sent_count, revenue: 0, currency: null,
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
  sending?: { live: boolean; ready: string[] };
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
  const total = summary.total;
  const overlap = overlapCount(summary, draft.brands);
  const unready = sending.live ? summary.brands.filter((brand) => !sending.ready.includes(brand.id)) : [];
  const ready = draft.subject.trim() && draft.body.trim();

  /** Saves the draft and returns it, so test and send always use what's on screen. */
  const save = async (quiet = false) => {
    setError("");
    const { campaign } = await call({
      action: "save", id: draft.id || undefined, subject: draft.subject, body: draft.body, buttonLabel: draft.buttonLabel, buttonUrl: draft.buttonUrl,
      productIds: draft.productIds, audience: audienceOf(draft),
    });
    set({ id: campaign.id });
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
    if (campaign.id === draft.id) setDraft(blank);
    router.refresh();
  });
  const remove = (campaign: EmailCampaign) => run(`delete-${campaign.id}`, async () => {
    await call({ action: "delete", id: campaign.id });
    if (campaign.id === draft.id) setDraft(blank);
    toast.success("Draft deleted");
    router.refresh();
  });
  const edit = (c: EmailCampaign) => {
    setDraft(draftOf(c));
    document.getElementById("campaign-editor")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return <>
    <div className="campaign-audience">
      <span><Users size={18} aria-hidden="true" /></span>
      <p><strong>{total} {total === 1 ? "subscriber" : "subscribers"}</strong> can receive your emails, sorted into lists by what they signed up for, bought or put in their bag. Only people who confirmed they want to hear from you are included, and every email has an unsubscribe link.</p>
    </div>

    {sending.live && (!sending.ready.length || unready.length > 0) && (
      <div className="campaign-audience campaign-sender" role="note">
        <span><AtSign size={18} aria-hidden="true" /></span>
        <p>{sending.ready.length
          ? <><strong>{unready.map((brand) => brand.name).join(", ")}</strong> can&apos;t send yet: each shop&apos;s emails go out from its own domain. People who signed up there are left out until you set one up.</>
          : <><strong>Your campaigns go out from your own domain.</strong> Set up a sending address to send a test or a campaign. You can write and save drafts meanwhile.</>}{" "}
          <Link href="/admin/email-sender">Open Email senders</Link></p>
      </div>
    )}

    <section id="campaign-editor" className="workspace-panel form-panel sl-create" aria-labelledby="campaign-editor-title">
      <div className="sl-create-head"><h2 id="campaign-editor-title">{draft.id ? "Edit draft" : "New email"}</h2><p>Plain and personal works best: a new product, a restock, a sale. Leave a blank line between paragraphs.</p></div>
      <div className="sl-grid">
        <fieldset className="sl-field sl-wide campaign-lists">
          <legend className="sl-label">Who gets this</legend>
          {multiBrand && (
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
            <span>Only people who have bought from you</span>
          </label>
          <small className="sl-hint" aria-live="polite">
            <strong>{people(audience)}</strong> will get this email.
            {overlap > 0 && ` ${people(overlap)} on both product lists get it once.`}
            {draft.brands.length === 1 && draft.brands[0] !== STANDALONE && ` It comes from ${summary.brands.find((b) => b.id === draft.brands[0])?.name ?? "that brand"}.`}
            {!draft.listsChosen && draft.productIds.length > 0 && " Lists follow the products you showcase until you pick your own."}
          </small>
        </fieldset>
        <label className="sl-field sl-wide">
          <span className="sl-label">Subject</span>
          <input value={draft.subject} onChange={(e) => set({ subject: e.target.value })} maxLength={150} placeholder="Our new serum is here" />
        </label>
        <label className="sl-field sl-wide">
          <span className="sl-label">Email</span>
          <textarea className="campaign-body" value={draft.body} onChange={(e) => set({ body: e.target.value })} maxLength={10000} rows={10} placeholder={"Hi there,\n\nWe've just launched something we think you'll love…"} />
        </label>
        {products.length > 0 && (
          <div className="sl-field sl-wide">
            <span className="sl-label" id="campaign-products-label">Showcase products <span className="optional">up to {SHOWCASE_MAX}</span></span>
            <div className="campaign-products" role="group" aria-labelledby="campaign-products-label">
              {products.map((p) => {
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
          </div>
        )}
        <label className="sl-field">
          <span className="sl-label">Button text <span className="optional">optional</span></span>
          <input value={draft.buttonLabel} onChange={(e) => set({ buttonLabel: e.target.value })} maxLength={40} placeholder="Shop now" />
        </label>
        <label className="sl-field">
          <span className="sl-label">Button link <span className="optional">optional</span></span>
          <input type="url" value={draft.buttonUrl} onChange={(e) => set({ buttonUrl: e.target.value })} maxLength={500} placeholder="https://" />
        </label>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="campaign-actions">
        <button type="button" className="button secondary" disabled={!ready || !!pending} onClick={() => run("save", async () => { await save(); })}>{pending === "save" ? "Saving…" : "Save draft"}</button>
        <button type="button" className="button secondary" disabled={!ready || !!pending} onClick={test}><Mail size={15} />{pending === "test" ? "Sending test…" : "Send me a test"}</button>
        <button type="button" className="button primary" disabled={!ready || !!pending || !audience} onClick={() => run("prepare", async () => { const campaign = await save(true); setConfirm({ kind: "send", campaign }); })}>
          <Send size={15} />Send to {people(audience)}
        </button>
      </div>
    </section>

    <section className="workspace-panel">
      <div className="panel-heading"><h2>Your emails <span className="count">{campaigns.length}</span></h2></div>
      {campaigns.length ? <RecordList rows={campaigns} facts={facts} states={CAMPAIGN_STATES} always={CAMPAIGN_STATES} stores={summary.brands} initial={view} noun={{ one: "email", many: "emails" }} searchLabel="Search by subject or words in the email" sorts={SORT_LABELS}>
        {(rows) => <div className="table-scroll"><table className="sl-table rl-table is-roomy is-stacked">
          <thead><tr><th>Email</th><th>Status</th><th>To</th><th>Reached</th><th><span className="sl-sr">Actions</span></th></tr></thead>
          <tbody>{rows.map((c) => <tr key={c.id}>
            <td><strong>{c.subject}</strong><p className="rl-snippet">{c.body.replace(/\s+/g, " ").slice(0, 200)}</p><small>Created {when(c.created_at)}{c.sale_id && <> · <Link href={`/admin/discounts/sale/${c.sale_id}`}>Part of a sale</Link></>}</small></td>
            <td className="is-state"><StateChip state={stateOf(c)} />{c.status !== "draft" && c.sent_at && <small>{when(c.sent_at)}</small>}</td>
            <td className="is-wide" data-label="To"><span className="campaign-to">{describeAudience(c.audience ?? null, summary.brands)}</span>{c.status === "draft" && <small>{people(audienceCount(summary, c.audience ?? null))} now</small>}</td>
            <td className="is-wide" data-label="Reached"><Reached campaign={c} /></td>
            <td className="sl-actions">
              {c.status === "draft" && <>
                <button type="button" className="button secondary small action-edit" onClick={() => edit(c)}><Pencil size={14} aria-hidden="true" />Edit</button>
                <button type="button" className="button secondary small action-delete" disabled={!!pending} onClick={() => setConfirm({ kind: "delete", campaign: c })}><Trash2 size={14} aria-hidden="true" />Delete</button>
              </>}
              {c.status === "sending" && <button type="button" className="button primary small" disabled={!!pending} onClick={() => send(c)}>{pending === `send-${c.id}` ? "Sending…" : "Continue sending"}</button>}
            </td>
          </tr>)}</tbody>
        </table></div>}
      </RecordList>
        : <div className="empty-state"><Mail size={28} /><h3>Your first email starts here.</h3><p>Tell your subscribers about a launch, a restock or a sale.</p></div>}
    </section>

    <AlertDialog open={!!confirm} onOpenChange={(open) => !open && setConfirm(null)}>
      <AlertDialogContent className="confirm-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{confirm?.kind === "send" ? `Send to ${people(audienceCount(summary, confirm.campaign.audience ?? null))}?` : "Delete this draft?"}</AlertDialogTitle>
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
