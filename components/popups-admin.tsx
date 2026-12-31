"use client";
import { useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowLeft, Check, Copy, ImagePlus, LoaderCircle, Monitor, MousePointerClick, Pause, Pencil, Play, Plus, RefreshCw, Smartphone, Sparkles, Trash2, Eye, Mail, Receipt,
} from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { DateTimeField } from "@/components/date-time-field";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { SignUpFollowUp } from "@/components/sign-up-follow-up";
import { PopupView } from "@/components/popup-view";
import { ReviewPicker, useUsableReviews } from "@/components/review-picker";
import { placeReview, type UsableReview } from "@/lib/review-refs";
import {
  campaignState, fromTemplate, liveProblems, POPUP_TEMPLATES, themeColors,
  type PopupContent, type PopupRules, type PopupStatus,
} from "@/lib/popups-shared";
import type { PopupRow } from "@/lib/popups";
import { FREE_SHIPPING_TOKEN } from "@/lib/free-shipping";

export type BrandOption = { id: string; name: string; vars: Record<string, string> };
export type ProductOption = { id: string; name: string; price: number | null; currency: string };
export type CodeOption = { code: string; label: string; usable: boolean };

type Draft = {
  id?: string; template: string; name: string; status: PopupStatus; content: PopupContent; rules: PopupRules;
  startsAt: string | null; endsAt: string | null; storefrontIds: string[]; discountCode: string | null; priority: number;
  /** The sale it belongs to, which decides its offer, dates and storefront. */
  saleId?: string | null;
};

const money = (cents: number, currency: string | null) => new Intl.NumberFormat("en", { style: "currency", currency: (currency ?? "usd").toUpperCase() }).format(cents / 100);
const when = (iso: string | null) => iso ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : null;
async function call(body: Record<string, unknown>) {
  const res = await fetch("/api/admin/popups", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data as { popups: PopupRow[]; popup?: PopupRow; paused?: string[] };
}

const LAYOUTS: { value: PopupContent["layout"]; label: string; hint: string }[] = [
  { value: "modal", label: "Centred", hint: "Over the page" },
  { value: "slide", label: "Slide-in", hint: "In a corner" },
  { value: "fullscreen", label: "Full screen", hint: "Takes over" },
  { value: "bar", label: "Bar", hint: "Top or bottom" },
];
const THEMES: { value: PopupContent["theme"]; label: string }[] = [
  { value: "brand", label: "Your brand" }, { value: "midnight", label: "Midnight" }, { value: "festive", label: "Festive" },
  { value: "blush", label: "Blush" }, { value: "cream", label: "Cream" }, { value: "custom", label: "Custom" },
];

function draftFrom(row: PopupRow): Draft {
  return { id: row.id, template: row.template, name: row.name, status: row.status, content: row.content, rules: row.rules, startsAt: row.starts_at, endsAt: row.ends_at, storefrontIds: row.storefront_ids, discountCode: row.discount_code, priority: row.priority, saleId: row.sale_id };
}

function Field({ label, hint, children, wide, htmlFor }: { label: string; hint?: string; children: React.ReactNode; wide?: boolean; htmlFor?: string }) {
  return (
    <div className={`pu-field${wide ? " is-wide" : ""}`}>
      <label className="pu-label" htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <small className="pu-hint">{hint}</small>}
    </div>
  );
}

/** A labelled shadcn Select. Values are strings; "" is stored as NONE so the Select always has a value. */
const NONE = "__none";
function Choice({ label, hint, value, options, onChange, wide }: {
  label: string; hint?: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void; wide?: boolean;
}) {
  const id = useId();
  const items = options.map((o) => ({ value: o.value || NONE, label: o.label }));
  return (
    <Field label={label} hint={hint} wide={wide} htmlFor={id}>
      <Select items={items} value={value || NONE} onValueChange={(v) => { if (v !== null) onChange(v === NONE ? "" : String(v)); }}>
        <SelectTrigger id={id} className="pu-select"><SelectValue /></SelectTrigger>
        <SelectContent>{items.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
      </Select>
    </Field>
  );
}

function Segmented<T extends string>({ value, options, onChange, label, compact }: { value: T; options: { value: T; label: string; hint?: string }[]; onChange: (v: T) => void; label: string; compact?: boolean }) {
  return (
    <div className="pu-field is-wide">
      <span className="pu-label" id={`pu-seg-${label}`}>{label}</span>
      <div className={`pu-segmented${compact ? " is-compact" : ""}`} role="radiogroup" aria-labelledby={`pu-seg-${label}`} style={{ "--pu-cols": !compact && options.length > 3 ? 2 : options.length } as React.CSSProperties}>
        {options.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? "is-on" : undefined} onClick={() => onChange(o.value)}>
            <span className="pu-radio" aria-hidden="true" />
            <span className="pu-seg-text"><strong>{o.label}</strong>{o.hint && <small>{o.hint}</small>}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];
const IMAGE_MAX = 4 * 1024 * 1024;

/** Drop an image or browse for one; once set, a large preview with Replace and Remove, and where it sits. */
function ImageField({ src, uploading, onFile, onRemove, placement, onPlacement }: {
  src: string | null; uploading: boolean; onFile: (file: File) => void; onRemove: () => void;
  placement: PopupContent["imagePlacement"]; onPlacement: (p: PopupContent["imagePlacement"]) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const take = (file: File | undefined) => {
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) { toast.error("Use a JPG, PNG, WebP or AVIF image."); return; }
    if (file.size > IMAGE_MAX) { toast.error("Choose an image smaller than 4 MB."); return; }
    onFile(file);
  };
  const drop = {
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); setOver(true); },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files?.[0]); },
  };
  return (
    <div className="pu-field is-wide">
      <span className="pu-label">Image</span>
      {src ? (
        <div className={`pu-image-card${over ? " is-over" : ""}`} {...drop}>
          <div className="pu-image-frame">
            {/* eslint-disable-next-line @next/next/no-img-element -- uploaded image preview from storage */}
            <img src={src} alt="" />
            {uploading && <span className="pu-image-busy"><LoaderCircle size={20} className="spin" />Uploading…</span>}
          </div>
          <div className="pu-image-side">
            <Segmented label="Placement" compact value={placement} onChange={onPlacement} options={[
              { value: "side", label: "Beside" }, { value: "top", label: "On top" }, { value: "background", label: "Behind" },
            ]} />
            <div className="pu-image-actions">
              <button type="button" className="action-btn is-neutral" disabled={uploading} onClick={() => fileRef.current?.click()}><RefreshCw size={14} />Replace</button>
              <button type="button" className="action-btn is-neutral pu-danger-text" disabled={uploading} onClick={onRemove}><Trash2 size={14} />Remove</button>
            </div>
          </div>
        </div>
      ) : (
        <button type="button" className={`pu-drop${over ? " is-over" : ""}`} disabled={uploading} onClick={() => fileRef.current?.click()} {...drop}>
          <span className="pu-drop-icon">{uploading ? <LoaderCircle size={20} className="spin" /> : <ImagePlus size={20} />}</span>
          <strong>{uploading ? "Uploading…" : over ? "Drop to upload" : "Drop an image here, or click to browse"}</strong>
          <small>JPG, PNG, WebP or AVIF, up to 4 MB. A landscape photo works best beside or behind the text.</small>
        </button>
      )}
      <input ref={fileRef} type="file" accept={IMAGE_TYPES.join(",")} hidden onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }} />
    </div>
  );
}

const nextAt = (days: number, hour: number, minute = 0) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, minute, 0, 0); return d; };
const endOfWeek = () => { const d = new Date(); d.setDate(d.getDate() + ((7 - d.getDay()) % 7 || 7)); d.setHours(23, 59, 0, 0); return d; };

/** /admin/popups: start from a template, edit with a live preview, schedule, go live, and see results. */
export function PopupsAdmin({ initial, brands, products, codes: initialCodes, mediaBase, fontClass, feature, editId }: {
  initial: PopupRow[]; brands: BrandOption[]; products: ProductOption[]; codes: CodeOption[]; mediaBase: string; fontClass: string;
  /** A pop-up chosen elsewhere (?edit=), such as a sale's. */
  editId?: string;
  /** A product chosen elsewhere (?product=): its unfinished pop-up opens, or a new one starts with it. */
  feature?: { productId: string; storefrontId: string | null };
}) {
  const [popups, setPopups] = useState(initial);
  const [codes, setCodes] = useState(initialCodes);
  const [draft, setDraft] = useState<Draft | null>(() => {
    const wanted = initial.find((p) => p.id === editId);
    if (wanted) return draftFrom(wanted);
    if (!feature) return null;
    const waiting = initial.find((p) => p.status === "draft" && (p.content.productId === feature.productId || p.content.buttonTarget === `product:${feature.productId}`));
    if (waiting) return draftFrom(waiting);
    const t = fromTemplate("new_arrivals");
    return { template: t.template, name: t.name, status: "draft", rules: t.rules, startsAt: t.startsAt, endsAt: t.endsAt, discountCode: null, priority: 0,
      content: { ...t.content, productId: feature.productId, buttonTarget: `product:${feature.productId}` }, storefrontIds: feature.storefrontId ? [feature.storefrontId] : [] };
  });
  const [pending, setPending] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<PopupRow | null>(null);

  const startFrom = (key: string) => {
    const t = fromTemplate(key);
    setDraft({ template: t.template, name: t.name, status: "draft", content: t.content, rules: t.rules, startsAt: t.startsAt, endsAt: t.endsAt, storefrontIds: [], discountCode: codes.find((c) => c.usable)?.code ?? null, priority: 0 });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  async function act(row: PopupRow, body: Record<string, unknown>, success: string) {
    setPending(row.id);
    try { const data = await call({ ...body, id: row.id }); setPopups(data.popups); toast.success(success); }
    catch (e) { toast.error((e as Error).message); }
    finally { setPending(null); }
  }

  if (draft) {
    return <PopupEditor draft={draft} setDraft={setDraft} brands={brands} products={products} codes={codes} setCodes={setCodes} mediaBase={mediaBase} fontClass={fontClass}
      onSaved={(list) => { setPopups(list); setDraft(null); }} />;
  }

  return <>
    <section className="workspace-panel pu-templates" aria-labelledby="pu-templates-title">
      <div className="panel-heading"><h2 id="pu-templates-title"><Sparkles size={18} />Start from a template</h2><span className="muted">Filled in and in your brand&apos;s colours. Change anything before it goes live.</span></div>
      <div className="pu-template-grid">
        {POPUP_TEMPLATES.map((t) => {
          const c = themeColors({ theme: t.content.theme ?? "brand", colors: { background: "#fff", text: "#111", accent: "#111" } });
          const brandVars = brands[0]?.vars ?? {};
          return (
            <button key={t.key} type="button" className="pu-template" onClick={() => startFrom(t.key)} style={brandVars as React.CSSProperties}>
              <span className={`pu-template-swatch is-${t.content.layout ?? "modal"}`} style={{ background: c.background, color: c.text }} aria-hidden="true">
                <i style={{ background: c.accent }} /><b>{t.content.eyebrow || t.name}</b>
              </span>
              <strong>{t.name}</strong>
              <small>{t.description}</small>
            </button>
          );
        })}
        <button type="button" className="pu-template is-blank" onClick={() => startFrom("custom")}>
          <span className="pu-template-swatch is-blank" aria-hidden="true"><Plus size={22} /></span>
          <strong>Blank</strong><small>Start with an empty pop-up.</small>
        </button>
      </div>
    </section>

    <section className="workspace-panel" aria-labelledby="pu-list-title">
      <div className="panel-heading"><h2 id="pu-list-title">Your pop-ups <span className="count">{popups.length}</span></h2><span className="muted">One shows per visit: the highest priority that fits the page.</span></div>
      {popups.length ? (
        <div className="pu-list">
          {popups.map((p) => {
            const state = campaignState(p);
            const ctr = p.views ? Math.round((p.clicks / p.views) * 100) : 0;
            const brandNames = p.storefront_ids.length ? p.storefront_ids.map((id) => brands.find((b) => b.id === id)?.name ?? "Removed storefront").join(", ") : "Every storefront";
            return (
              <article key={p.id} className="pu-row">
                <div className="pu-row-main">
                  <span className={`pu-state is-${state.toLowerCase()}`}>{state}</span>
                  <h3>{p.name}</h3>
                  <p>{LAYOUTS.find((l) => l.value === p.content.layout)?.label} · {brandNames} · {when(p.starts_at) ? `${when(p.starts_at)} → ${when(p.ends_at) ?? "no end date"}` : when(p.ends_at) ? `until ${when(p.ends_at)}` : "No dates"}{p.discount_code ? ` · code ${p.discount_code}` : ""}{p.created_by === "assistant" ? " · drafted by your assistant" : ""}</p>
                </div>
                <dl className="pu-stats">
                  <div><dt><Eye size={13} />Views</dt><dd>{p.views.toLocaleString()}</dd></div>
                  <div><dt><MousePointerClick size={13} />Clicks</dt><dd>{p.clicks.toLocaleString()}<small>{p.views ? ` ${ctr}%` : ""}</small></dd></div>
                  {p.content.offer === "email" && <div><dt><Mail size={13} />Sign-ups</dt><dd>{p.signups.toLocaleString()}</dd></div>}
                  {p.discount_code && <div><dt><Receipt size={13} />Orders</dt><dd>{p.stats.orders}<small>{p.stats.orders ? ` ${money(p.stats.revenue, p.stats.currency)}` : ""}</small></dd></div>}
                </dl>
                <div className="pu-row-actions">
                  <button type="button" className="action-btn is-neutral" onClick={() => setDraft(draftFrom(p))}><Pencil size={14} />Edit</button>
                  {p.sale_id ? <Link className="action-btn is-neutral" href={`/admin/discounts/sale/${p.sale_id}`}>Open its sale</Link> : <>{p.status === "live"
                    ? <button type="button" className="action-btn is-neutral" disabled={pending === p.id} onClick={() => act(p, { action: "status", status: "paused" }, `${p.name} is paused`)}><Pause size={14} />Pause</button>
                    : <button type="button" className="action-btn is-primary" disabled={pending === p.id} onClick={() => act(p, { action: "status", status: "live" }, `${p.name} is live`)}><Play size={14} />Go live</button>}
                  <button type="button" className="action-btn is-neutral" aria-label={`Duplicate ${p.name}`} title="Duplicate" disabled={pending === p.id} onClick={() => act(p, { action: "duplicate" }, "Copy saved as a draft")}><Copy size={14} /></button>
                  <button type="button" className="action-btn is-danger" aria-label={`Delete ${p.name}`} title="Delete" disabled={pending === p.id} onClick={() => setConfirmDelete(p)}><Trash2 size={14} /></button></>}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="empty-state"><Sparkles size={28} /><h3>Your first campaign is a click away.</h3><p>Pick a template above. It&apos;s saved as a draft until you press Go live.</p></div>
      )}
    </section>

    <AlertDialog open={!!confirmDelete} onOpenChange={(open) => !open && setConfirmDelete(null)}>
      <AlertDialogContent className="confirm-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {confirmDelete?.name}?</AlertDialogTitle>
          <AlertDialogDescription>It stops showing straight away and its results are deleted. Its discount code keeps working; pause it under Sales and codes if you want it to end too.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction className="danger" onClick={() => { const p = confirmDelete!; setConfirmDelete(null); void act(p, { action: "delete" }, `${p.name} deleted`); }}>Delete</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}

function PopupEditor({ draft, setDraft, brands, products, codes, setCodes, mediaBase, fontClass, onSaved }: {
  draft: Draft; setDraft: (d: Draft | null) => void; brands: BrandOption[]; products: ProductOption[]; codes: CodeOption[];
  setCodes: (c: CodeOption[]) => void; mediaBase: string; fontClass: string; onSaved: (list: PopupRow[]) => void;
}) {
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [saving, setSaving] = useState<"draft" | "live" | null>(null);
  const [uploading, setUploading] = useState(false);
  const [newCode, setNewCode] = useState(""), [newPercent, setNewPercent] = useState("15"), [codeBusy, setCodeBusy] = useState(false), [showNewCode, setShowNewCode] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);
  const c = draft.content, r = draft.rules;
  const setC = (patch: Partial<PopupContent>) => setDraft({ ...draft, content: { ...c, ...patch } });
  const setR = (patch: Partial<PopupRules>) => setDraft({ ...draft, rules: { ...r, ...patch } });
  const previewBrand = brands.find((b) => draft.storefrontIds.includes(b.id)) ?? brands[0];
  const problems = liveProblems({ content: c, discount_code: draft.discountCode, starts_at: draft.startsAt, ends_at: draft.endsAt });
  const product = c.productId ? products.find((p) => p.id === c.productId) : null;
  const usable = useUsableReviews(c.layout !== "bar");
  // A storefront only ever shows reviews of its own products.
  const fits = (review: UsableReview) => !!review.storefrontId && (!draft.storefrontIds.length || draft.storefrontIds.includes(review.storefrontId));
  const chosenReview = c.review ? usable.reviews?.find((review) => review.id === c.review!.id && fits(review)) : undefined;
  const review = c.review && c.layout !== "bar" ? placeReview(c.review, chosenReview) : null;
  const isLink = c.buttonTarget.startsWith("https://") || c.buttonTarget.startsWith("/");

  const previewPopup = useMemo(() => ({
    // The store's own amount takes its place when shoppers see it.
    content: { ...c, eyebrow: c.eyebrow.replaceAll(FREE_SHIPPING_TOKEN, "orders of $…"), heading: c.heading.replaceAll(FREE_SHIPPING_TOKEN, "orders of $…"), body: c.body.replaceAll(FREE_SHIPPING_TOKEN, "orders of $…") }, endsAt: draft.endsAt,
    imageUrl: c.imagePath ? mediaBase + c.imagePath : null,
    code: c.offer === "code" ? draft.discountCode ?? "YOURCODE" : c.offer === "email" ? draft.discountCode : null,
    product: product ? { name: product.name, href: "#", image: null, price: product.price, currency: product.currency } : null,
    review: review ? { ...review, href: "#" } : null,
    buttonHref: c.buttonLabel ? "#" : null,
  }), [c, draft.endsAt, draft.discountCode, mediaBase, product, review]);

  async function upload(file: File) {
    setUploading(true);
    try {
      const form = new FormData(); form.append("image", file);
      const res = await fetch("/api/admin/site/media", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "The image couldn't be uploaded.");
      setC({ imagePath: data.path });
    } catch (e) { toast.error((e as Error).message); }
    finally { setUploading(false); }
  }

  async function createCode() {
    setCodeBusy(true);
    try {
      const res = await fetch("/api/admin/discounts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "create", code: newCode, kind: "percent", value: Number(newPercent), label: draft.name, expiresAt: draft.endsAt ?? "" }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "The code couldn't be created.");
      const code = data.code.code as string;
      setCodes([{ code, label: `${code} · ${newPercent}% off`, usable: true }, ...codes]);
      setDraft({ ...draft, discountCode: code });
      setShowNewCode(false); setNewCode("");
      toast.success(`${code} created`, { description: `${newPercent}% off${draft.endsAt ? `, ends with the campaign` : ""}.` });
    } catch (e) { toast.error((e as Error).message); }
    finally { setCodeBusy(false); }
  }

  async function save(goLive: boolean) {
    setSaving(goLive ? "live" : "draft");
    try {
      const data = await call({ action: "save", id: draft.id, template: draft.template, name: draft.name, content: c, rules: r, startsAt: draft.startsAt, endsAt: draft.endsAt, storefrontIds: draft.storefrontIds, discountCode: draft.discountCode, priority: draft.priority });
      let list = data.popups;
      const id = data.popup?.id ?? draft.id;
      if (goLive && id && draft.status !== "live") list = (await call({ action: "status", id, status: "live" })).popups;
      if (data.paused?.length) toast.warning("Saved and paused", { description: data.paused[0] });
      else toast.success(goLive ? `${draft.name} is live` : "Saved", { description: goLive ? (draft.startsAt && Date.parse(draft.startsAt) > Date.now() ? `It starts ${when(draft.startsAt)}.` : "Visitors see it from now on.") : draft.status === "live" ? "Changes are live." : "Saved as a draft." });
      onSaved(list);
    } catch (e) { toast.error((e as Error).message); }
    finally { setSaving(null); }
  }

  const positions = c.layout === "slide" ? [{ value: "bottom-right" as const, label: "Bottom right" }, { value: "bottom-left" as const, label: "Bottom left" }]
    : c.layout === "bar" ? [{ value: "top" as const, label: "Top" }, { value: "bottom" as const, label: "Bottom" }] : null;

  return (
    <div className="pu-editor">
      <div className="pu-editor-bar">
        <button type="button" className="action-btn is-neutral" onClick={() => setDraft(null)}><ArrowLeft size={15} />All pop-ups</button>
        <input className="pu-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={80} aria-label="Campaign name" />
        <div className="pu-editor-actions">
          <button type="button" className="action-btn is-neutral" disabled={!!saving || !draft.name.trim()} onClick={() => save(false)}>{saving === "draft" ? "Saving…" : draft.status === "live" || draft.saleId ? "Save changes" : "Save draft"}</button>
          {draft.status !== "live" && !draft.saleId && <button type="button" className="action-btn is-primary" disabled={!!saving || problems.length > 0 || !draft.name.trim()} title={problems[0]} onClick={() => save(true)}><Play size={14} />{saving === "live" ? "Going live…" : "Save & go live"}</button>}
        </div>
      </div>
      {draft.saleId && <p className="pu-problems is-info" role="note">This pop-up is part of a sale. Change its words and design here; its offer, dates and storefront are set in <Link href={`/admin/discounts/sale/${draft.saleId}`}>the sale</Link>.</p>}
      {problems.length > 0 && !draft.saleId && <p className="pu-problems" role="status">Before it can go live: {problems.join(" ")}</p>}

      <div className="pu-editor-grid">
        <div className="pu-form">
          <fieldset className="pu-section">
            <legend>Words</legend>
            <Field label="Small line above" hint="Optional, like BLACK FRIDAY" htmlFor="pu-eyebrow"><input id="pu-eyebrow" value={c.eyebrow} maxLength={40} onChange={(e) => setC({ eyebrow: e.target.value })} /></Field>
            <Field label="Heading" hint={[c.eyebrow, c.heading, c.body].some((text) => text.includes(FREE_SHIPPING_TOKEN)) ? `Keep ${FREE_SHIPPING_TOKEN}: each store shows its own free-shipping amount there, like “orders of $50 or more”.` : undefined} htmlFor="pu-heading"><input id="pu-heading" value={c.heading} maxLength={120} onChange={(e) => setC({ heading: e.target.value })} /></Field>
            {c.layout !== "bar" && <Field label="Text" wide htmlFor="pu-body"><textarea id="pu-body" rows={3} value={c.body} maxLength={400} onChange={(e) => setC({ body: e.target.value })} /></Field>}
            <Field label="Button" hint="Leave empty for no button" htmlFor="pu-button"><input id="pu-button" value={c.buttonLabel} maxLength={40} onChange={(e) => setC({ buttonLabel: e.target.value })} /></Field>
            {c.layout !== "bar" && <Field label="Close link" hint="Optional, like “No thanks”" htmlFor="pu-dismiss"><input id="pu-dismiss" value={c.dismissLabel} maxLength={40} onChange={(e) => setC({ dismissLabel: e.target.value })} /></Field>}
            {c.offer !== "email" && !draft.saleId && (
              <Choice label="Button goes to" value={isLink ? "link" : c.buttonTarget} onChange={(v) => setC({ buttonTarget: v === "link" ? "https://" : v })} options={[
                { value: "shop", label: "The shop" }, { value: "home", label: "Home page" },
                ...products.map((p) => ({ value: `product:${p.id}`, label: `Product: ${p.name}` })),
                { value: "link", label: "A link…" },
              ]} />
            )}
            {c.offer !== "email" && isLink && !draft.saleId && (
              <Field label="Link" hint="https://… or a storefront page like /collections/sale" htmlFor="pu-link"><input id="pu-link" value={c.buttonTarget} onChange={(e) => setC({ buttonTarget: e.target.value })} /></Field>
            )}
          </fieldset>

          <fieldset className="pu-section">
            <legend>Offer</legend>
            {!draft.saleId && <Segmented label="What it offers" value={c.offer} onChange={(offer) => setC({ offer })} options={[
              { value: "none", label: "No offer", hint: "Just the message" }, { value: "code", label: "Show a code", hint: "With a copy button" }, { value: "email", label: "Code for an email", hint: "Grows your list" },
            ]} />}
            {c.offer !== "none" && !draft.saleId && (
              <div className="pu-field is-wide pu-code-pick">
                <Choice label="Discount code" wide value={draft.discountCode ?? ""} onChange={(v) => setDraft({ ...draft, discountCode: v || null })}
                  hint={c.offer === "email" ? "Shown after they sign up. Choose “No code” to just collect emails." : "Shoppers copy it and enter it at checkout."}
                  options={[{ value: "", label: c.offer === "email" ? "No code" : "Choose a code" }, ...codes.map((code) => ({ value: code.code, label: `${code.label}${code.usable ? "" : " (paused or used up)"}` }))]} />
                {showNewCode ? (
                  <div className="pu-new-code">
                    <div className="pu-field"><label className="pu-label" htmlFor="pu-new-code">New code</label><input id="pu-new-code" placeholder="BLACKFRIDAY25" value={newCode} maxLength={24} onChange={(e) => setNewCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ""))} /></div>
                    <div className="pu-field pu-percent"><label className="pu-label" htmlFor="pu-new-percent">Percent off</label><span className="pu-suffix"><input id="pu-new-percent" type="number" min={1} max={90} value={newPercent} onChange={(e) => setNewPercent(e.target.value)} /><b>%</b></span></div>
                    <div className="pu-new-code-actions">
                      <button type="button" className="action-btn is-primary" disabled={codeBusy || newCode.length < 3} onClick={() => void createCode()}>{codeBusy ? "Creating…" : "Create code"}</button>
                      <button type="button" className="action-btn is-neutral" onClick={() => setShowNewCode(false)}>Cancel</button>
                    </div>
                  </div>
                ) : <button type="button" className="pu-link-button" onClick={() => setShowNewCode(true)}><Plus size={14} />Create a new code</button>}
              </div>
            )}
            {c.offer === "email" && <>
              <SignUpFollowUp shops={draft.storefrontIds ?? []} />
              <Field label="Email box placeholder" htmlFor="pu-email-ph"><input id="pu-email-ph" value={c.emailPlaceholder} maxLength={40} onChange={(e) => setC({ emailPlaceholder: e.target.value })} /></Field>
              <Field label="After they sign up: heading" htmlFor="pu-success-h"><input id="pu-success-h" value={c.successHeading} maxLength={80} onChange={(e) => setC({ successHeading: e.target.value })} /></Field>
              <Field label="After they sign up: text" wide htmlFor="pu-success-b"><textarea id="pu-success-b" rows={2} value={c.successBody} maxLength={300} onChange={(e) => setC({ successBody: e.target.value })} /></Field>
            </>}
            {c.layout !== "bar" && (
              <Choice label="Feature a product" hint="Shows its photo and price as a small card." value={c.productId ?? ""} onChange={(v) => setC({ productId: v || null })}
                options={[{ value: "", label: "None" }, ...products.map((p) => ({ value: p.id, label: p.name }))]} />
            )}
            {c.layout !== "bar" && <div className="pu-review">
              <ReviewPicker usable={usable} allowed={fits} value={c.review ?? null} onChange={(next) => setC({ review: next })} />
              {chosenReview && draft.storefrontIds.length !== 1 && brands.length > 1 && <small>Shows only in {brands.find((b) => b.id === chosenReview.storefrontId)?.name ?? "the store that sells this product"}. Elsewhere the pop-up appears without it.</small>}
            </div>}
            <label className={`pu-switch-row${c.layout !== "bar" ? "" : " is-wide"}`}>
              <Switch checked={c.countdown} onCheckedChange={(v) => setC({ countdown: v === true })} />
              <span><strong>Countdown</strong><small>{draft.endsAt ? `Counts down to ${when(draft.endsAt)}.` : "Counts down to the end date: set one below."}</small></span>
            </label>
          </fieldset>

          <fieldset className="pu-section">
            <legend>Design</legend>
            <Segmented label="Layout" value={c.layout} onChange={(layout) => setC({ layout, position: layout === "slide" ? "bottom-right" : layout === "bar" ? "top" : "center" })} options={LAYOUTS} />
            {positions && <Segmented label="Position" compact value={c.position} onChange={(position) => setC({ position })} options={positions} />}
            <div className="pu-field is-wide">
              <span className="pu-label" id="pu-colours">Colours</span>
              <div className="pu-themes" role="radiogroup" aria-labelledby="pu-colours">
                {THEMES.map((t) => {
                  const col = themeColors({ theme: t.value, colors: c.colors });
                  return (
                    <button key={t.value} type="button" role="radio" aria-checked={c.theme === t.value} className={c.theme === t.value ? "is-on" : undefined} onClick={() => setC({ theme: t.value })} style={previewBrand?.vars as React.CSSProperties}>
                      <span style={{ background: col.background, color: col.text }}><i style={{ background: col.accent }} /></span>{t.label}
                    </button>
                  );
                })}
              </div>
            </div>
            {c.theme === "custom" && (
              <div className="pu-colors is-wide">
                {(["background", "text", "accent"] as const).map((k) => (
                  <label key={k} className="pu-color"><input type="color" value={c.colors[k]} onChange={(e) => setC({ colors: { ...c.colors, [k]: e.target.value } })} /><span>{k === "accent" ? "Button" : k[0].toUpperCase() + k.slice(1)}<small>{c.colors[k].toUpperCase()}</small></span></label>
                ))}
              </div>
            )}
            <Choice label="Decoration" value={c.decoration} onChange={(v) => setC({ decoration: v as PopupContent["decoration"] })} options={[
              { value: "none", label: "None" }, { value: "snow", label: "Falling snow" }, { value: "confetti", label: "Confetti" }, { value: "sparkle", label: "Sparkles" }, { value: "stripes", label: "Bold stripes" },
            ]} />
            {c.layout !== "bar" && (
              <ImageField src={c.imagePath ? mediaBase + c.imagePath : null} uploading={uploading} onFile={(f) => void upload(f)} onRemove={() => setC({ imagePath: null })}
                placement={c.imagePlacement} onPlacement={(imagePlacement) => setC({ imagePlacement })} />
            )}
          </fieldset>

          {!draft.saleId && <fieldset className="pu-section">
            <legend>Dates and storefronts</legend>
            <Field label="Starts" hint="Empty starts as soon as it's live.">
              <DateTimeField label="Starts" placeholder="As soon as it's live" value={draft.startsAt} onChange={(startsAt) => setDraft({ ...draft, startsAt })} defaultTime={{ hour: 9, minute: 0 }}
                presets={[{ label: "Now", value: () => new Date() }, { label: "Tomorrow 9 AM", value: () => nextAt(1, 9) }]} />
            </Field>
            <Field label="Ends" hint="It switches itself off. Empty runs until you pause it.">
              <DateTimeField label="Ends" placeholder="No end date" value={draft.endsAt} min={draft.startsAt} onChange={(endsAt) => setDraft({ ...draft, endsAt })} defaultTime={{ hour: 23, minute: 59 }}
                presets={[{ label: "In 24 hours", value: () => new Date(Date.now() + 86_400_000) }, { label: "End of Sunday", value: endOfWeek }]} />
            </Field>
            {draft.startsAt && draft.endsAt && Date.parse(draft.endsAt) <= Date.parse(draft.startsAt) && <p className="pu-warn is-wide">The end is before the start, so it would never show.</p>}
            {brands.length > 1 && (
              <div className="pu-field is-wide">
                <span className="pu-label" id="pu-storefronts">Storefronts</span>
                <div className="pu-chips" role="group" aria-labelledby="pu-storefronts">
                  <button type="button" aria-pressed={!draft.storefrontIds.length} className={!draft.storefrontIds.length ? "is-on" : undefined} onClick={() => setDraft({ ...draft, storefrontIds: [] })}>{!draft.storefrontIds.length && <Check size={14} />}Every storefront</button>
                  {brands.map((b) => {
                    const on = draft.storefrontIds.includes(b.id);
                    return <button key={b.id} type="button" aria-pressed={on} className={on ? "is-on" : undefined} onClick={() => setDraft({ ...draft, storefrontIds: on ? draft.storefrontIds.filter((id) => id !== b.id) : [...draft.storefrontIds, b.id] })}>{on && <Check size={14} />}{b.name}</button>;
                  })}
                </div>
              </div>
            )}
            <Field label="Priority" hint="When two pop-ups fit the same page, the higher number shows (0–100)." htmlFor="pu-priority" wide>
              <input id="pu-priority" className="pu-short" type="number" min={0} max={100} value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} />
            </Field>
          </fieldset>}

          <fieldset className="pu-section">
            <legend>Who sees it, and when</legend>
            <Choice label="Shows" value={r.trigger} onChange={(v) => setR({ trigger: v as PopupRules["trigger"] })} options={[
              { value: "immediate", label: "As the page opens" }, { value: "delay", label: "After a few seconds" }, { value: "scroll", label: "After scrolling down" }, { value: "exit", label: "When they're about to leave" },
            ]} hint={r.trigger === "exit" ? "On phones, where there's no pointer, it shows after 25 seconds instead." : undefined} />
            {r.trigger === "delay" && <Field label="Seconds" htmlFor="pu-delay"><input id="pu-delay" type="number" min={0} max={120} value={r.delaySeconds} onChange={(e) => setR({ delaySeconds: Number(e.target.value) || 0 })} /></Field>}
            {r.trigger === "scroll" && <Field label="Scrolled (%)" htmlFor="pu-scroll"><input id="pu-scroll" type="number" min={5} max={100} value={r.scrollPercent} onChange={(e) => setR({ scrollPercent: Number(e.target.value) || 40 })} /></Field>}
            {(r.trigger === "immediate" || r.trigger === "exit") && <span aria-hidden="true" />}
            <Choice label="On" value={r.pages} onChange={(v) => setR({ pages: v as PopupRules["pages"] })} options={[
              { value: "all", label: "Every page" }, { value: "home", label: "The home page" }, { value: "products", label: "Product pages" }, { value: "selected", label: "Chosen products" },
            ]} />
            <Choice label="Visitors" value={r.visitors} onChange={(v) => setR({ visitors: v as PopupRules["visitors"] })} options={[
              { value: "all", label: "Everyone" }, { value: "new", label: "First-time visitors" }, { value: "returning", label: "Returning visitors" },
            ]} />
            {r.pages === "selected" && (
              <div className="pu-field is-wide">
                <span className="pu-label" id="pu-products">Products</span>
                <div className="pu-chips" role="group" aria-labelledby="pu-products">
                  {products.map((p) => {
                    const on = r.productIds.includes(p.id);
                    return <button key={p.id} type="button" aria-pressed={on} className={on ? "is-on" : undefined} onClick={() => setR({ productIds: on ? r.productIds.filter((id) => id !== p.id) : [...r.productIds, p.id] })}>{on && <Check size={14} />}{p.name}</button>;
                  })}
                </div>
              </div>
            )}
            <Choice label="How often" value={r.frequency} onChange={(v) => setR({ frequency: v as PopupRules["frequency"] })} options={[
              { value: "once", label: "Once per visitor" }, { value: "day", label: "At most once a day" }, { value: "session", label: "Once per visit" },
            ]} />
            <Choice label="Devices" value={r.devices} onChange={(v) => setR({ devices: v as PopupRules["devices"] })} options={[
              { value: "all", label: "All devices" }, { value: "desktop", label: "Computers only" }, { value: "mobile", label: "Phones only" },
            ]} />
          </fieldset>
        </div>

        <aside className="pu-preview" aria-label="Preview">
          <div className="pu-preview-head">
            <span>Preview{previewBrand ? ` · ${previewBrand.name}` : ""}</span>
            <div className="pu-device" role="radiogroup" aria-label="Device">
              <button type="button" role="radio" aria-checked={device === "desktop"} className={device === "desktop" ? "is-on" : undefined} onClick={() => setDevice("desktop")} aria-label="Computer"><Monitor size={15} /></button>
              <button type="button" role="radio" aria-checked={device === "mobile"} className={device === "mobile" ? "is-on" : undefined} onClick={() => setDevice("mobile")} aria-label="Phone"><Smartphone size={15} /></button>
              <button type="button" className="pu-replay" onClick={() => setPreviewKey((k) => k + 1)}>Replay</button>
            </div>
          </div>
          <div className={`pu-stage is-${device} ${fontClass}`} style={previewBrand?.vars as React.CSSProperties}>
            <div className="pu-fake-page" aria-hidden="true">
              <div className="pu-fake-header"><b>{previewBrand?.name ?? "Your store"}</b><span /><span /><span /></div>
              <div className="pu-fake-hero" />
              <div className="pu-fake-grid"><span /><span /><span /></div>
            </div>
            <PopupView key={previewKey} popup={previewPopup} preview />
          </div>
          <p className="pu-hint">Brand colours and fonts come from {previewBrand ? previewBrand.name : "your storefront"}. Nothing here is sent or counted.</p>
        </aside>
      </div>
    </div>
  );
}
