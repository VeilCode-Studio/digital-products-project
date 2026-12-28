"use client";
import { useId } from "react";
import { Check, CircleAlert, ShoppingBag, Sparkles } from "lucide-react";
import { monaSans } from "@/app/studio-fonts";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { GoogleCategoryPicker } from "@/components/google/category-picker";
import {
  AGE_GROUPS, AGE_LABELS, colorProblem, GENDER_LABELS, GENDERS, googleNeeds, googleOptions, googleProblems, parseGoogleListing, sizeProblem, wordySize,
  type AgeGroup, type Gender, type GoogleListing,
} from "@/lib/google-product";
import { suggestGoogle, supplierWords } from "@/lib/google-suggest";
import { TextField } from "./fields";
import type { Draft } from "./draft";

const NONE = "none";
type Item = { value: string; label: string };

function Pick({ label, optional, value, items, onChange, help, placeholder }: {
  label: string; optional?: boolean; value: string | null; items: Item[]; onChange: (value: string) => void; help?: string; placeholder?: string;
}) {
  const id = useId();
  return (
    <div className="se-field">
      <span className="se-label"><span className="se-label-text" id={id}>{label}{optional && <span className="optional">Optional</span>}</span></span>
      <Select items={items} value={value} onValueChange={(next) => { if (next !== null) onChange(String(next)); }}>
        <SelectTrigger className="gl-select" aria-labelledby={id}><SelectValue placeholder={placeholder} /></SelectTrigger>
        <SelectContent alignItemWithTrigger={false} className={monaSans.variable}>{items.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
      </Select>
      {help && <span className="field-help">{help}</span>}
    </div>
  );
}

/** What Google and Pinterest are told about the product. Saved with the page; shoppers never see it. */
export function GoogleListingPanel({ draft, update }: { draft: Draft; update: (change: (current: Draft) => Draft) => void }) {
  const id = useId();
  const listing: GoogleListing = draft.page.google ?? {};
  const active = draft.variants.filter((variant) => variant.active);
  const needs = googleNeeds(listing.category);
  const problems = googleProblems(listing, active);
  const options = draft.options.filter((option) => option.name.trim());
  const first = Object.fromEntries(options.map((option) => [option.name, option.values[0] ?? ""]));
  const from = googleOptions(listing, first), automatic = googleOptions({}, first);
  const sizes = options.find((option) => option.name === from.size)?.values ?? [];

  const set = (change: Partial<GoogleListing>) => update((current) => {
    const next: GoogleListing = { ...current.page.google, ...change };
    for (const key of Object.keys(next) as (keyof GoogleListing)[]) if (next[key] === undefined || next[key] === "") delete next[key];
    if (next.sizes && !Object.values(next.sizes).some((label) => label.trim())) delete next.sizes;
    const page = { ...current.page };
    if (Object.keys(next).length) page.google = next;
    else delete page.google;
    return { ...current, page };
  });
  const relabel = (shown: string, label: string) => {
    const kept = Object.fromEntries(Object.entries(listing.sizes ?? {}).filter(([value]) => sizes.includes(value) && value !== shown));
    set({ sizes: label ? { ...kept, [shown]: label } : kept });
  };
  const suggested = suggestGoogle({
    name: draft.name, tagline: draft.tagline, variants: active,
    supplier: [...new Set(active.map((variant) => supplierWords(variant.supplierUrl)))].filter((words): words is string => !!words),
  }, listing);
  const optionItems = options.map((option) => ({ value: option.name, label: `The “${option.name}” option` }));
  const refused = (() => { try { parseGoogleListing(listing); return null; } catch (error) { return (error as Error).message; } })();

  return (
    <section className="workspace-panel form-panel gl-panel" id="se-google">
      <div className="form-section-heading">
        <span className="step-number"><ShoppingBag size={15} aria-hidden /></span>
        <div>
          <h2>Google product details</h2>
          <p>Google asks for these before it lists some products, clothing most of all. They go to Google and Pinterest only; your product page doesn&apos;t change.</p>
        </div>
      </div>

      {active.length > 0 && (problems.length
        ? <ul className="gl-check" aria-label="What Google still needs">{problems.map((problem) => <li key={problem.text}><CircleAlert size={15} aria-hidden />{problem.text}</li>)}</ul>
        : <p className="gl-check is-ready" role="status"><span><Check size={15} aria-hidden /> Google has the details it needs for this category.</span></p>)}

      {problems.length > 0 && suggested && (
        <div className="gl-suggest">
          <Sparkles size={16} aria-hidden />
          <div><strong>PodStore can fill this in</strong>
            <ul>{suggested.lines.map((line) => <li key={line.what}><b>{line.what}</b> <span>{line.why}</span></li>)}</ul></div>
          <button type="button" className="action-btn is-primary" onClick={() => set(suggested.listing)}>Use these</button>
        </div>
      )}

      <div className="se-field">
        <span className="se-label"><span className="se-label-text" id={`${id}-category`}>Google category</span></span>
        <GoogleCategoryPicker value={listing.category} labelledBy={`${id}-category`} onChange={(next) => set({ category: next?.id })} />
        <span className="field-help">Pick the closest match. Clothing and shoes need all the details below; most other products need none.</span>
      </div>

      <div className="gl-columns">
        <Pick label="Who it's for" optional={!needs.gender} value={listing.gender ?? null} placeholder="Not set"
          items={[{ value: NONE, label: "Not set" }, ...GENDERS.map((gender) => ({ value: gender, label: GENDER_LABELS[gender] }))]}
          onChange={(value) => set({ gender: value === NONE ? undefined : (value as Gender) })} />
        <Pick label="Age group" optional={!needs.ageGroup} value={listing.ageGroup ?? null} placeholder="Not set"
          items={[{ value: NONE, label: "Not set" }, ...AGE_GROUPS.map((group) => ({ value: group, label: AGE_LABELS[group] }))]}
          onChange={(value) => set({ ageGroup: value === NONE ? undefined : (value as AgeGroup) })} />
      </div>

      <div className="gl-columns">
        {options.length > 0 && <Pick label="Colour comes from" value={from.color ?? NONE}
          items={[...optionItems, ...(automatic.color ? [] : [{ value: NONE, label: "One colour for every option" }])]}
          onChange={(value) => set({ colorOption: value === NONE ? undefined : value })}
          help={from.color ? `Google gets “${first[from.color]}” for the first one.` : undefined} />}
        {!from.color && <TextField label="Colour" optional={!needs.color} max={100} value={listing.color ?? ""} placeholder="Natural"
          invalid={!!listing.color && !!colorProblem(listing.color)} help="The product's main colour. For two or three, use a slash: Black/White."
          onChange={(color) => set({ color })} />}
        {options.length > 0 && <Pick label="Size comes from" value={from.size ?? NONE}
          items={[...optionItems, ...(automatic.size ? [] : [{ value: NONE, label: "One size for every option" }])]}
          onChange={(value) => set({ sizeOption: value === NONE ? undefined : value })}
          help={from.size ? `Google gets “${listing.sizes?.[first[from.size]] || first[from.size]}” for the first one.` : undefined} />}
        {!from.size && <TextField label="Size" optional={!needs.size} max={100} value={listing.size ?? ""} placeholder="One size"
          invalid={!!listing.size && !!sizeProblem(listing.size)} help="Only needed for clothing and shoes." onChange={(size) => set({ size })} />}
      </div>

      {sizes.length > 0 && (
        <div className="gl-sizes">
          <h3>Size labels for Google</h3>
          <p className="field-help">Leave a box empty to send the size as shoppers see it. Fill it in when the size has extra words, like “M” for “M Recommended 85 105kg”.</p>
          <ul>
            {sizes.map((size) => (
              <li key={size} className={wordySize(size) ? "is-wordy" : ""}>
                <span>{size}</span>
                <input aria-label={`Google's label for ${size}`} value={listing.sizes?.[size] ?? ""} maxLength={100} placeholder={wordySize(size) ? "Short label" : size}
                  onChange={(event) => relabel(size, event.target.value)} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {refused && <p className="se-inline-error" role="alert">{refused}</p>}
    </section>
  );
}
