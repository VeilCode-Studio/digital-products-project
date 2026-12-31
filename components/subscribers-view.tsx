"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Details } from "./marketing-actions";
import { Info, Gift, Store, Tag } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SignUpFollowUp } from "@/components/sign-up-follow-up";
import { RecordList, StateChip } from "@/components/record-list";
import { SUBSCRIBER_STATES, type RecordFacts, type RecordView, type SortLabels } from "@/lib/record-list";
import { brandName, type Brand, type Segment } from "@/lib/audience-lists";

type ProductChoice = { id: string; name: string; hasFile: boolean; live: boolean };
type Row = { id: string; email: string; marketing: boolean; source: string; consented: string | null; wording: string | null; confirmations: {storefront_id: string; confirmed_at: string | null; consent_text: string | null}[]; unsubscribed: string | null; joined: string; downloads: number; lists?: Segment | null; storefront?: string | null };

const stateOf = (row: Row, store: string) => row.unsubscribed ? "Unsubscribed" :
  row.marketing && (store === "all" || (row.storefront ?? "standalone") === store || row.confirmations.some(c => c.storefront_id === store && c.confirmed_at)) ? "Subscribed" : "Not subscribed";
const facts = (row: Row): RecordFacts => ({
  state: stateOf(row, "all"), name: row.email, text: [row.lists?.digital && "digital", row.lists?.physical && "physical", row.lists?.buyer && "buyer"].map((word) => word || null),
  storefrontId: null, createdAt: row.joined, endsAt: null, orders: row.downloads, revenue: 0, currency: null,
});
const SORT_LABELS: SortLabels = { newest: "Newest first", oldest: "Oldest first", name: "Email A to Z", orders: "Most downloads" };

/** The email lists someone is on (lib/audience-lists.ts); campaigns choose from these. */
function Lists({ segment, brands }: { segment: Segment | null | undefined; brands: Brand[] }) {
  if (!segment) return <small>Not on a list</small>;
  const tags = [segment.digital && "Digital", segment.physical && "Physical"].filter(Boolean) as string[];
  return <span className="list-tags">
    {tags.length ? tags.map((tag) => <span key={tag} className={`list-tag ${tag.toLowerCase()}`}>{tag}</span>) : <span className="list-tag">Not linked yet</span>}
    {segment.buyer && <span className="list-tag buyer">Customer</span>}
    {brands.length > 1 && segment.brands.map((id) => <span key={id} className="list-tag brand">{brandName(brands, id)}</span>)}
  </span>;
}
type Summary = { total: number; consented: number; unsubscribed: number; last7: number };

const NONE = "none";
const day = (value: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));

/** The Subscribers page (/admin/subscribers): pick the free download, then watch the list grow. */
export function SubscribersView({ giftProductId, products, subscribers, summary, brands = [], view }: { giftProductId: string | null; products: ProductChoice[]; subscribers: Row[]; summary: Summary; brands?: Brand[]; view: RecordView }) {
  const router = useRouter();
  const [gift, setGift] = useState(giftProductId ?? NONE);
  const [pending, setPending] = useState(false);
  const usable = products.filter((product) => product.hasFile);
  const items = [{ value: NONE, label: "No free download" }, ...usable.map((product) => ({ value: product.id, label: `${product.name}${product.live ? "" : " (not for sale)"}` }))];

  const save = async (next: string) => {
    setGift(next); setPending(true);
    try {
      const response = await fetch("/api/admin/subscribers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "gift", productId: next === NONE ? null : next }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
      toast.success(next === NONE ? "Free download switched off" : "Free download saved", { description: next === NONE ? "The sign-up form is hidden on your site." : "The sign-up form now shows on your homepage and product pages." });
      router.refresh();
    } catch (failure) { toast.error((failure as Error).message); setGift(giftProductId ?? NONE); }
    setPending(false);
  };

  const [showGift, setShowGift] = useState(false);
  const [person, setPerson] = useState<Row | null>(null);
  const [store, setStore] = useState(view.store);
  const [segment, setSegment] = useState("All segments");
  const options = [{value:"all", label:"All stores"}, ...brands.map(b => ({value:b.id,label:b.name}))];
  const segments = ["All segments","Digital","Physical","Customer"];
  const storeLabel = store === "all" ? "All stores" : brandName(brands,store);
  const filtered = subscribers.filter(row => segment === "All segments" || (segment === "Customer" ? row.lists?.buyer : segment === "Digital" ? row.lists?.digital : row.lists?.physical));
  const evidence = person && [
    {storefront_id:person.storefront ?? "standalone", confirmed_at:person.consented, consent_text:person.wording, source:person.source},
    ...person.confirmations.map(c => ({...c, source:"Additional signup"})),
  ];
  const current = evidence?.find(c => store === "all" || c.storefront_id === store);
  return <>
    <div className="admin-page-heading mk-head">
      <div><h1>Subscribers</h1><p>Manage contacts and marketing consent across your stores.</p></div>
      <div className="mk-buttons">
        <button className="button secondary" aria-expanded={showGift} onClick={() => setShowGift(!showGift)}>Signup incentive</button>
        {!!summary.total && <a download className="button secondary" href="/api/admin/subscribers/export" title="Export all workspace contacts">Export CSV</a>}
      </div>
    </div>
    {showGift && <section className="workspace-panel form-panel sl-create" aria-labelledby="sub-gift-title">
      <div className="sl-create-head"><h2 id="sub-gift-title">Free download</h2><p>Visitors get this product by email in exchange for their address. A short guide or checklist works best; it can be a product you don&apos;t sell.</p></div>
      <div className="sl-grid">
        <div className="sl-field sl-wide">
          <span className="sl-label" id="sub-gift-label">Give away</span>
          <Select items={items} value={gift} onValueChange={(value) => { if (value !== null && value !== gift) void save(String(value)); }}>
            <SelectTrigger aria-labelledby="sub-gift-label" className="sl-trigger" disabled={pending}><SelectValue /></SelectTrigger>
            <SelectContent>{items.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
          </Select>
          <small className="sl-hint">{usable.length ? "Only digital products with an uploaded file can be given away." : "Upload a digital product's file first; it then appears here."}</small>
        </div>
        <SignUpFollowUp once="If they tick the box for your emails, once they open the download" />
      </div>
    </section>}
    <div className="mk-summary">
      <Select items={options} value={store} onValueChange={v => { if (v) setStore(String(v)); }}>
        <SelectTrigger className="rl-select" aria-label="Consent by store"><Store size={16}/><SelectValue/></SelectTrigger>
        <SelectContent>{options.map(o => <SelectItem value={o.value} key={o.value}>{o.label}</SelectItem>)}</SelectContent>
      </Select>
      <span><b>{summary.total}</b> contacts</span>
      <span><b>{subscribers.filter(row => stateOf(row,store) === "Subscribed").length}</b> subscribed{store !== "all" && " to selected store"}</span>
      <span><b>{summary.unsubscribed}</b> unsubscribed across all stores</span>
    </div>
    <section className="workspace-panel mk-panel mk-contacts">
      <div className="sl-create-head"><h2>{store === "all" ? "All contacts" : "Consent for " + storeLabel}</h2>
        <p>{store === "all" ? "Select a store to check individual permissions." : "All workspace contacts shown with consent for this store."} CSV exports include all contacts.</p></div>
      {subscribers.length ? <RecordList storeScope={store} filterKey={segment} rows={filtered} facts={row => ({...facts(row), state:stateOf(row,store)})} states={SUBSCRIBER_STATES} always={SUBSCRIBER_STATES} stores={[]} initial={{...view, q:""}} noun={{ one: "contact", many: "contacts" }} searchLabel="Search email addresses" sorts={SORT_LABELS} privateSearch
        extraFilters={<Select value={segment} onValueChange={v => {if (v) setSegment(String(v));}}>
          <SelectTrigger aria-label="Segment" className="rl-select"><Tag size={15}/><SelectValue/></SelectTrigger>
          <SelectContent>{segments.map(v => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent>
        </Select>}>
        {rows => <div className="table-scroll"><table className="sl-table rl-table is-stacked">
          <thead><tr><th>Email</th><th>Marketing consent</th><th>Segments</th><th>Joined</th><th>Action</th></tr></thead>
          <tbody>{rows.map(entry => <tr key={entry.id} className={person?.id === entry.id ? "mk-selected" : undefined}>
            <td><strong>{entry.email}</strong></td>
            <td className="is-state"><StateChip state={stateOf(entry,store)}/></td>
            <td data-label="Segments" className="is-wide"><Lists segment={entry.lists} brands={[]}/></td>
            <td data-label="Joined">{day(entry.joined)}</td>
            <td className="sl-actions"><button className="mk-link" onClick={() => setPerson(entry)}>View details</button></td>
          </tr>)}</tbody>
        </table></div>}
      </RecordList> : <div className="empty-state"><Gift size={28}/><h3>No contacts yet</h3><p>Set up a signup incentive to grow your list.</p></div>}
    </section>
    <div className="workspace-note"><Info size={16}/> Marketing consent and sender readiness are checked separately before sending.</div>
    {person && <Details title="Subscriber details" side close={() => setPerson(null)}>
      <h3>{person.email}</h3>
      <section><h4>Marketing consent</h4>
        <dl><dt>Store</dt><dd>{current ? brandName(brands,current.storefront_id) : storeLabel}</dd>
        <dt>Status</dt><dd><StateChip state={stateOf(person,store === "all" && current ? current.storefront_id : store)}/></dd>
        <dt>Source</dt><dd>{current?.source ?? "No record"}</dd>
        <dt>Recorded</dt><dd>{person.unsubscribed ? day(person.unsubscribed) : current?.confirmed_at ? day(current.confirmed_at) : "—"}</dd></dl>
        <details><summary>Consent records</summary>
          {evidence?.map(c => <p key={c.storefront_id}>{brandName(brands,c.storefront_id)} · {c.confirmed_at ? day(c.confirmed_at) : "No confirmation date"}<br/>{c.consent_text}</p>)}
          {person.unsubscribed && <p>Unsubscribed across all stores on {day(person.unsubscribed)}</p>}
        </details>
      </section>
      <section><details><summary>Store subscriptions</summary>{brands.map(b => <p key={b.id}>{b.name} · {stateOf(person,b.id)}</p>)}</details></section>
      <section><h4>Segments</h4><Lists segment={person.lists} brands={brands}/></section>
      <section><h4>Downloads</h4>{person.downloads}</section>
    </Details>}
  </>;
}
