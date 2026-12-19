"use client";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeft, Copy, ImagePlus, Monitor, MousePointerClick, Pause, Pencil, Play, Plus, Smartphone, Sparkles, Trash2, Eye, Mail, Receipt, X,
} from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { PopupView } from "@/components/popup-view";
import {
  campaignState, fromTemplate, liveProblems, POPUP_TEMPLATES, themeColors,
  type PopupContent, type PopupRules, type PopupStatus,
} from "@/lib/popups-shared";
import type { PopupRow } from "@/lib/popups";

export type BrandOption = { id: string; name: string; vars: Record<string, string> };
export type ProductOption = { id: string; name: string; price: number | null; currency: string };
export type CodeOption = { code: string; label: string; usable: boolean };

type Draft = {
  id?: string; template: string; name: string; status: PopupStatus; content: PopupContent; rules: PopupRules;
  startsAt: string | null; endsAt: string | null; storefrontIds: string[]; discountCode: string | null; priority: number;
};

const money = (cents: number, currency: string | null) => new Intl.NumberFormat("en", { style: "currency", currency: (currency ?? "usd").toUpperCase() }).format(cents / 100);
const when = (iso: string | null) => iso ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : null;
/** ISO ↔ the value of a datetime-local input, in the owner's own time zone. */
const toLocal = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const fromLocal = (value: string) => (value ? new Date(value).toISOString() : null);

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
  return { id: row.id, template: row.template, name: row.name, status: row.status, content: row.content, rules: row.rules, startsAt: row.starts_at, endsAt: row.ends_at, storefrontIds: row.storefront_ids, discountCode: row.discount_code, priority: row.priority };
}

function Field({ label, hint, children, wide }: { label: string; hint?: string; children: React.ReactNode; wide?: boolean }) {
  return <label className={`pu-field${wide ? " is-wide" : ""}`}><span className="pu-label">{label}</span>{children}{hint && <small className="pu-hint">{hint}</small>}</label>;
}
function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string; hint?: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="pu-segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? "is-on" : undefined} onClick={() => onChange(o.value)}>
          <strong>{o.label}</strong>{o.hint && <small>{o.hint}</small>}
        </button>
      ))}
    </div>
  );
}

/** /admin/popups: start from a template, edit with a live preview, schedule, go live, and see results. */
export function PopupsAdmin({ initial, brands, products, codes: initialCodes, mediaBase, fontClass }: {
  initial: PopupRow[]; brands: BrandOption[]; products: ProductOption[]; codes: CodeOption[]; mediaBase: string; fontClass: string;
}) {
  const [popups, setPopups] = useState(initial);
  const [codes, setCodes] = useState(initialCodes);
  const [draft, setDraft] = useState<Draft | null>(null);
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
                  {p.status === "live"
                    ? <button type="button" className="action-btn is-neutral" disabled={pending === p.id} onClick={() => act(p, { action: "status", status: "paused" }, `${p.name} is paused`)}><Pause size={14} />Pause</button>
                    : <button type="button" className="action-btn is-primary" disabled={pending === p.id} onClick={() => act(p, { action: "status", status: "live" }, `${p.name} is live`)}><Play size={14} />Go live</button>}
                  <button type="button" className="action-btn is-neutral" aria-label={`Duplicate ${p.name}`} title="Duplicate" disabled={pending === p.id} onClick={() => act(p, { action: "duplicate" }, "Copy saved as a draft")}><Copy size={14} /></button>
                  <button type="button" className="action-btn is-danger" aria-label={`Delete ${p.name}`} title="Delete" disabled={pending === p.id} onClick={() => setConfirmDelete(p)}><Trash2 size={14} /></button>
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
          <AlertDialogDescription>It stops showing straight away and its results are deleted. Its discount code keeps working; pause it in Discount codes if you want it to end too.</AlertDialogDescription>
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
  const fileRef = useRef<HTMLInputElement>(null);
  const c = draft.content, r = draft.rules;
  const setC = (patch: Partial<PopupContent>) => setDraft({ ...draft, content: { ...c, ...patch } });
  const setR = (patch: Partial<PopupRules>) => setDraft({ ...draft, rules: { ...r, ...patch } });
  const previewBrand = brands.find((b) => draft.storefrontIds.includes(b.id)) ?? brands[0];
  const problems = liveProblems({ content: c, discount_code: draft.discountCode, starts_at: draft.startsAt, ends_at: draft.endsAt });
  const product = c.productId ? products.find((p) => p.id === c.productId) : null;

  const previewPopup = useMemo(() => ({
    content: c, endsAt: draft.endsAt,
    imageUrl: c.imagePath ? mediaBase + c.imagePath : null,
    code: c.offer === "code" ? draft.discountCode ?? "YOURCODE" : c.offer === "email" ? draft.discountCode : null,
    product: product ? { name: product.name, href: "#", image: null, price: product.price, currency: product.currency } : null,
    buttonHref: c.buttonLabel ? "#" : null,
  }), [c, draft.endsAt, draft.discountCode, mediaBase, product]);

  async function upload(file: File) {
    setUploading(true);
    try {
      const form = new FormData(); form.append("image", file);
      const res = await fetch("/api/admin/site/media", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "The image couldn't be uploaded.");
      setC({ imagePath: data.path });
    } catch (e) { toast.error((e as Error).message); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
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
          <button type="button" className="action-btn is-neutral" disabled={!!saving || !draft.name.trim()} onClick={() => save(false)}>{saving === "draft" ? "Saving…" : draft.status === "live" ? "Save changes" : "Save draft"}</button>
          {draft.status !== "live" && <button type="button" className="action-btn is-primary" disabled={!!saving || problems.length > 0 || !draft.name.trim()} title={problems[0]} onClick={() => save(true)}><Play size={14} />{saving === "live" ? "Going live…" : "Save & go live"}</button>}
        </div>
      </div>
      {problems.length > 0 && <p className="pu-problems" role="status">Before it can go live: {problems.join(" ")}</p>}

      <div className="pu-editor-grid">
        <div className="pu-form">
          <fieldset className="pu-section">
            <legend>Words</legend>
            <Field label="Small line above" hint="Optional, like BLACK FRIDAY"><input value={c.eyebrow} maxLength={40} onChange={(e) => setC({ eyebrow: e.target.value })} /></Field>
            <Field label="Heading"><input value={c.heading} maxLength={120} onChange={(e) => setC({ heading: e.target.value })} /></Field>
            {c.layout !== "bar" && <Field label="Text" wide><textarea rows={3} value={c.body} maxLength={400} onChange={(e) => setC({ body: e.target.value })} /></Field>}
            <Field label="Button"><input value={c.buttonLabel} maxLength={40} onChange={(e) => setC({ buttonLabel: e.target.value })} placeholder="Leave empty for no button" /></Field>
            {c.offer !== "email" && (
              <Field label="Button goes to">
                <select value={c.buttonTarget.startsWith("https://") || c.buttonTarget.startsWith("/") ? "link" : c.buttonTarget} onChange={(e) => setC({ buttonTarget: e.target.value === "link" ? "https://" : e.target.value })}>
                  <option value="shop">The shop</option>
                  <option value="home">Home page</option>
                  {products.map((p) => <option key={p.id} value={`product:${p.id}`}>Product: {p.name}</option>)}
                  <option value="link">A link…</option>
                </select>
              </Field>
            )}
            {c.offer !== "email" && (c.buttonTarget.startsWith("https://") || c.buttonTarget.startsWith("/")) && (
              <Field label="Link" hint="https://… or a page on your storefront like /collections/sale"><input value={c.buttonTarget} onChange={(e) => setC({ buttonTarget: e.target.value })} /></Field>
            )}
            {c.layout !== "bar" && <Field label="Close link" hint="Optional, like “No thanks”"><input value={c.dismissLabel} maxLength={40} onChange={(e) => setC({ dismissLabel: e.target.value })} /></Field>}
          </fieldset>

          <fieldset className="pu-section">
            <legend>Offer</legend>
            <Segmented label="Offer" value={c.offer} onChange={(offer) => setC({ offer })} options={[
              { value: "none", label: "No offer" }, { value: "code", label: "Show a code", hint: "Copy button" }, { value: "email", label: "Code for an email", hint: "Grows your list" },
            ]} />
            {c.offer !== "none" && (
              <div className="pu-code-pick">
                <Field label="Discount code" hint={c.offer === "email" ? "Shown after they sign up. Leave empty to just collect emails." : "Shoppers copy it and enter it at checkout."}>
                  <select value={draft.discountCode ?? ""} onChange={(e) => setDraft({ ...draft, discountCode: e.target.value || null })}>
                    <option value="">{c.offer === "email" ? "No code" : "Choose a code"}</option>
                    {codes.map((code) => <option key={code.code} value={code.code}>{code.label}{code.usable ? "" : " (paused or used up)"}</option>)}
                  </select>
                </Field>
                {showNewCode ? (
                  <div className="pu-new-code">
                    <input aria-label="New code" placeholder="BLACKFRIDAY25" value={newCode} maxLength={24} onChange={(e) => setNewCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ""))} />
                    <span className="pu-percent"><input aria-label="Percent off" type="number" min={1} max={90} value={newPercent} onChange={(e) => setNewPercent(e.target.value)} />% off</span>
                    <button type="button" className="action-btn is-accent" disabled={codeBusy || newCode.length < 3} onClick={() => void createCode()}>{codeBusy ? "Creating…" : "Create"}</button>
                    <button type="button" className="action-btn is-neutral" aria-label="Cancel" onClick={() => setShowNewCode(false)}><X size={14} /></button>
                  </div>
                ) : <button type="button" className="pu-link-button" onClick={() => setShowNewCode(true)}><Plus size={14} />Create a new code</button>}
              </div>
            )}
            {c.offer === "email" && <>
              <Field label="Email box placeholder"><input value={c.emailPlaceholder} maxLength={40} onChange={(e) => setC({ emailPlaceholder: e.target.value })} /></Field>
              <Field label="After they sign up: heading"><input value={c.successHeading} maxLength={80} onChange={(e) => setC({ successHeading: e.target.value })} /></Field>
              <Field label="After they sign up: text" wide><textarea rows={2} value={c.successBody} maxLength={300} onChange={(e) => setC({ successBody: e.target.value })} /></Field>
            </>}
            <label className="pu-check"><input type="checkbox" checked={c.countdown} onChange={(e) => setC({ countdown: e.target.checked })} />Show a countdown to the end date</label>
            {c.layout !== "bar" && (
              <Field label="Feature a product" hint="Shows its photo and price as a small card.">
                <select value={c.productId ?? ""} onChange={(e) => setC({ productId: e.target.value || null })}>
                  <option value="">None</option>
                  {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
            )}
          </fieldset>

          <fieldset className="pu-section">
            <legend>Design</legend>
            <Segmented label="Layout" value={c.layout} onChange={(layout) => setC({ layout, position: layout === "slide" ? "bottom-right" : layout === "bar" ? "top" : "center" })} options={LAYOUTS} />
            {positions && <Segmented label="Position" value={c.position} onChange={(position) => setC({ position })} options={positions} />}
            <div className="pu-themes" role="radiogroup" aria-label="Colours">
              {THEMES.map((t) => {
                const col = themeColors({ theme: t.value, colors: c.colors });
                return (
                  <button key={t.value} type="button" role="radio" aria-checked={c.theme === t.value} className={c.theme === t.value ? "is-on" : undefined} onClick={() => setC({ theme: t.value })} style={previewBrand?.vars as React.CSSProperties}>
                    <span style={{ background: col.background, color: col.text }}><i style={{ background: col.accent }} /></span>{t.label}
                  </button>
                );
              })}
            </div>
            {c.theme === "custom" && (
              <div className="pu-colors">
                {(["background", "text", "accent"] as const).map((k) => (
                  <label key={k} className="pu-color"><input type="color" value={c.colors[k]} onChange={(e) => setC({ colors: { ...c.colors, [k]: e.target.value } })} />{k === "accent" ? "Button" : k[0].toUpperCase() + k.slice(1)}</label>
                ))}
              </div>
            )}
            <Field label="Decoration">
              <select value={c.decoration} onChange={(e) => setC({ decoration: e.target.value as PopupContent["decoration"] })}>
                <option value="none">None</option><option value="snow">Falling snow</option><option value="confetti">Confetti</option><option value="sparkle">Sparkles</option><option value="stripes">Bold stripes</option>
              </select>
            </Field>
            {c.layout !== "bar" && (
              <div className="pu-image">
                <span className="pu-label">Image</span>
                {c.imagePath ? (
                  <div className="pu-image-row">
                    {/* eslint-disable-next-line @next/next/no-img-element -- uploaded image preview */}
                    <img src={mediaBase + c.imagePath} alt="" />
                    <Segmented label="Image placement" value={c.imagePlacement} onChange={(imagePlacement) => setC({ imagePlacement })} options={[{ value: "side", label: "Beside" }, { value: "top", label: "On top" }, { value: "background", label: "Behind" }]} />
                    <button type="button" className="action-btn is-danger" onClick={() => setC({ imagePath: null })}><Trash2 size={14} />Remove</button>
                  </div>
                ) : (
                  <button type="button" className="pu-upload" disabled={uploading} onClick={() => fileRef.current?.click()}><ImagePlus size={18} />{uploading ? "Uploading…" : "Add an image (JPG, PNG or WebP, up to 4 MB)"}</button>
                )}
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/avif" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
              </div>
            )}
          </fieldset>

          <fieldset className="pu-section">
            <legend>Dates and storefronts</legend>
            <Field label="Starts" hint="Empty starts as soon as it's live."><input type="datetime-local" value={toLocal(draft.startsAt)} onChange={(e) => setDraft({ ...draft, startsAt: fromLocal(e.target.value) })} /></Field>
            <Field label="Ends" hint="It switches itself off. Empty runs until you pause it."><input type="datetime-local" value={toLocal(draft.endsAt)} onChange={(e) => setDraft({ ...draft, endsAt: fromLocal(e.target.value) })} /></Field>
            {brands.length > 1 && (
              <div className="pu-field is-wide">
                <span className="pu-label">Storefronts</span>
                <div className="pu-chips">
                  <button type="button" className={!draft.storefrontIds.length ? "is-on" : undefined} onClick={() => setDraft({ ...draft, storefrontIds: [] })}>Every storefront</button>
                  {brands.map((b) => {
                    const on = draft.storefrontIds.includes(b.id);
                    return <button key={b.id} type="button" aria-pressed={on} className={on ? "is-on" : undefined} onClick={() => setDraft({ ...draft, storefrontIds: on ? draft.storefrontIds.filter((id) => id !== b.id) : [...draft.storefrontIds, b.id] })}>{b.name}</button>;
                  })}
                </div>
              </div>
            )}
            <Field label="Priority" hint="When two pop-ups fit the same page, the higher number shows."><input type="number" min={0} max={100} value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} /></Field>
          </fieldset>

          <fieldset className="pu-section">
            <legend>Who sees it, and when</legend>
            <Field label="Shows">
              <select value={r.trigger} onChange={(e) => setR({ trigger: e.target.value as PopupRules["trigger"] })}>
                <option value="immediate">As the page opens</option><option value="delay">After a few seconds</option><option value="scroll">After scrolling down</option><option value="exit">When they&apos;re about to leave</option>
              </select>
            </Field>
            {r.trigger === "delay" && <Field label="Seconds"><input type="number" min={0} max={120} value={r.delaySeconds} onChange={(e) => setR({ delaySeconds: Number(e.target.value) || 0 })} /></Field>}
            {r.trigger === "scroll" && <Field label="Scrolled (%)"><input type="number" min={5} max={100} value={r.scrollPercent} onChange={(e) => setR({ scrollPercent: Number(e.target.value) || 40 })} /></Field>}
            {r.trigger === "exit" && <p className="pu-hint is-wide">On phones, where there&apos;s no pointer, it shows after 25 seconds instead.</p>}
            <Field label="On">
              <select value={r.pages} onChange={(e) => setR({ pages: e.target.value as PopupRules["pages"] })}>
                <option value="all">Every page</option><option value="home">The home page</option><option value="products">Product pages</option><option value="selected">Chosen products</option>
              </select>
            </Field>
            {r.pages === "selected" && (
              <div className="pu-field is-wide">
                <span className="pu-label">Products</span>
                <div className="pu-chips">
                  {products.map((p) => {
                    const on = r.productIds.includes(p.id);
                    return <button key={p.id} type="button" aria-pressed={on} className={on ? "is-on" : undefined} onClick={() => setR({ productIds: on ? r.productIds.filter((id) => id !== p.id) : [...r.productIds, p.id] })}>{p.name}</button>;
                  })}
                </div>
              </div>
            )}
            <Field label="Visitors">
              <select value={r.visitors} onChange={(e) => setR({ visitors: e.target.value as PopupRules["visitors"] })}>
                <option value="all">Everyone</option><option value="new">First-time visitors</option><option value="returning">Returning visitors</option>
              </select>
            </Field>
            <Field label="How often">
              <select value={r.frequency} onChange={(e) => setR({ frequency: e.target.value as PopupRules["frequency"] })}>
                <option value="once">Once per visitor</option><option value="day">At most once a day</option><option value="session">Once per visit</option>
              </select>
            </Field>
            <Field label="Devices">
              <select value={r.devices} onChange={(e) => setR({ devices: e.target.value as PopupRules["devices"] })}>
                <option value="all">Phones and computers</option><option value="desktop">Computers only</option><option value="mobile">Phones only</option>
              </select>
            </Field>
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
