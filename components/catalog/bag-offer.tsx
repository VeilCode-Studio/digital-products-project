"use client";
import { useCallback, useId, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { LoaderCircle, Plus, ShoppingBag } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { canPick, optionGroups, pick, pickedLook, pickedVariant, type OptionGroup, type Picks } from "@/lib/option-picks";
import type { SiteProduct } from "@/lib/store-site";
import { swatch } from "@/lib/swatches";
import { money } from "./store-cart";

// The order bump: one more product, added from inside the bag. A product with options has them picked
// right here, so the shopper never leaves the bag.

const named = (name: string) => `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name.toLowerCase()}`;

type Choice = { value: string; fill?: string; photo?: string };

/**
 * How one group is shown on the card, in about two rows: colour dots when every colour has its own, the
 * names when they fit, else a photo of each. Null when none of these works, and a selector is used.
 */
function cardChoices(group: OptionGroup, variants: SiteProduct["variants"]): Choice[] | null {
  const distinct = (list: (string | null | undefined)[]): list is string[] => list.every(Boolean) && new Set(list).size === list.length;
  const { values } = group;
  const fills = values.map((value) => (/^colou?r$/i.test(group.name) ? swatch(value) : null));
  if (values.length <= 14 && distinct(fills)) return values.map((value, i) => ({ value, fill: fills[i]! }));
  if (values.reduce((width, value) => width + 34 + value.length * 7.5, 0) <= 560) return values.map((value) => ({ value }));
  const photos = values.map((value) => variants.find((v) => (v.options?.[group.name] ?? v.label) === value && v.image)?.image);
  if (values.length <= 12 && distinct(photos)) return values.map((value, i) => ({ value, photo: photos[i]! }));
  return null;
}

export function BagOffer({ product, headline, storeId, storefrontId, demo, full, onAdd }: {
  product: SiteProduct;
  headline?: string;
  storeId: string;
  storefrontId?: string;
  /** Previews and showrooms: nothing to check with the server. */
  demo: boolean;
  /** The bag holds as many different items as it can. */
  full: boolean;
  onAdd: (variantId?: string) => void;
}) {
  const router = useRouter();
  const id = useId();
  const groups = useMemo(() => (product.kind === "physical" ? optionGroups(product.variants) : []), [product]);
  const [picks, setPicks] = useState<Picks>({});
  /** What to say next to a selector: a missing choice, or one that had to be let go. */
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [missing, setMissing] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  /** A price the server gave that differs from the one this page was opened with. */
  const [latest, setLatest] = useState<{ variantId: string | null; price: number } | null>(null);
  const adding = useRef(false);
  const card = useRef<HTMLElement>(null);

  const variant = product.kind === "physical" ? pickedVariant(product.variants, groups, picks) : null;
  const look = pickedLook(product, groups, picks);
  const known = latest && latest.variantId === (variant?.id ?? null) ? latest.price : null;
  const price = known ?? (product.kind === "digital" ? product.price : variant?.price ?? look.low);
  const direct = useMemo(() => (groups.length === 1 ? cardChoices(groups[0], product.variants) : null), [groups, product]);

  function choose(name: string, value: string) {
    const next = pick(product.variants, groups, picks, name, value);
    setPicks(next.picks);
    setMissing((list) => list.filter((item) => item !== name));
    setNotes(Object.fromEntries(next.dropped.map((item) => [item.name, `${item.value} isn't available in ${value}. Choose another.`])));
    setError("");
  }

  async function submit() {
    if (adding.current) return;
    setError("");
    const needed = groups.filter((group) => !picks[group.name]).map((group) => group.name);
    if (needed.length) {
      setMissing(needed);
      setNotes(Object.fromEntries(needed.map((name) => [name, `Choose ${named(name)}.`])));
      const first = card.current?.querySelector(`[data-group="${groups.findIndex((group) => group.name === needed[0])}"]`);
      first?.querySelector<HTMLElement>("input:not(:disabled), button")?.focus();
      return;
    }
    if (product.kind === "physical" && !variant) return setError("That choice isn't available. Please pick another.");
    if (full) return setError("Your bag is full. Remove an item to add this one.");
    if (demo) return onAdd(variant?.id);
    adding.current = true;
    setBusy(true);
    try {
      const response = await fetch("/api/cart/offer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storeId, storefrontId, productId: product.id, variantId: variant?.id ?? null }),
        signal: AbortSignal.timeout(10_000),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.price !== "number") {
        // Sold out or withdrawn since the page opened: fetch the current choices, keeping the shopper's.
        if (response.status === 409) router.refresh();
        setError(result?.error || "We couldn't add this just now. Please try again.");
      } else if (result.price !== price) {
        setLatest({ variantId: variant?.id ?? null, price: result.price });
        router.refresh();
        setError(`The price is now ${money(result.price, product.currency)}. Press Add to continue.`);
      } else onAdd(variant?.id);
    } catch {
      setError("We couldn't add this just now. Check your connection and try again.");
    } finally {
      adding.current = false;
      setBusy(false);
    }
  }

  return (
    <aside className="catalog-bump" aria-labelledby={`${id}-heading ${id}-title`} ref={card}>
      <div className="catalog-bump-top">
        <span className="catalog-cart-thumb">
          {look.image ? <Image src={look.image} alt="" width={88} height={110} unoptimized={demo} /> : <ShoppingBag size={22} />}
        </span>
        <div className="catalog-bump-copy">
          <small className="catalog-bump-kicker" id={`${id}-heading`}>Add to your order</small>
          <strong id={`${id}-title`}>{product.name}</strong>
          {headline && <p>{headline}</p>}
          <div className="catalog-bump-row">
            <span aria-live="polite">{price == null ? "" : `${!variant && look.from ? "From " : ""}${money(price, product.currency)}`}</span>
            <button type="button" className="catalog-bump-add" data-live="" onClick={submit} aria-disabled={busy} aria-label={busy ? `Adding ${product.name}` : `Add ${product.name} to your bag`}>
              {busy ? <LoaderCircle size={14} className="catalog-bump-spin" aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
              {busy ? "Adding…" : "Add"}
            </button>
          </div>
        </div>
      </div>
      {groups.length > 0 && (
        <div className="catalog-bump-options" data-columns={direct ? undefined : Math.min(2, groups.length)}>
          {groups.map((group, index) => {
            const shared = {
              group, index, id: `${id}-${index}`, note: notes[group.name] ?? "", invalid: missing.includes(group.name),
              value: picks[group.name] ?? "", busy,
              open: (value: string) => canPick(product.variants, groups, picks, group.name, value),
              onChoose: (value: string) => choose(group.name, value),
            };
            return direct ? <Buttons key={group.name} {...shared} choices={direct} demo={demo} /> : <Selector key={group.name} {...shared} />;
          })}
        </div>
      )}
      <p className="catalog-bump-error" role="alert">{error}</p>
    </aside>
  );
}

type GroupProps = {
  group: OptionGroup;
  index: number;
  id: string;
  note: string;
  invalid: boolean;
  value: string;
  busy: boolean;
  open: (value: string) => boolean;
  onChoose: (value: string) => void;
};

function Buttons({ group, index, id, note, invalid, value, busy, open, onChoose, choices, demo }: GroupProps & { choices: Choice[]; demo: boolean }) {
  return (
    <fieldset className="catalog-bump-group" data-group={index} aria-describedby={`${id}-note`} disabled={busy}>
      <legend>{group.name}{value && <>: <b>{value}</b></>}</legend>
      <div className="catalog-bump-choices">
        {choices.map(({ value: option, fill, photo }) => {
          const available = open(option);
          return (
            <label key={option} className={photo ? "catalog-bump-photo" : fill ? "catalog-bump-swatch" : "catalog-bump-chip"} title={available ? option : `${option}, sold out`}>
              <input type="radio" name={id} value={option} checked={value === option} disabled={!available}
                aria-describedby={invalid ? `${id}-note` : undefined} onChange={() => onChoose(option)} />
              {photo ? <span><Image src={photo} alt="" width={40} height={40} unoptimized={demo} /><span className="catalog-sr">{option}</span></span>
                : fill ? <span style={{ background: fill }}><span className="catalog-sr">{option}</span></span>
                  : <span>{option}</span>}
              {!available && <span className="catalog-sr">, sold out</span>}
            </label>
          );
        })}
      </div>
      <p id={`${id}-note`} className="catalog-bump-note" aria-live="polite">{note}</p>
    </fieldset>
  );
}

function Selector({ group, index, id, note, invalid, value, busy, open, onChoose }: GroupProps) {
  // The list opens inside the bag's dialog: a modal dialog covers anything outside it.
  const [host, setHost] = useState<HTMLElement | null>(null);
  const place = useCallback((node: HTMLDivElement | null) => setHost(node?.closest<HTMLElement>("dialog") ?? null), []);
  const placeholder = `Choose ${named(group.name)}`;
  return (
    <div className="catalog-bump-group" data-group={index} ref={place}>
      <span className="catalog-bump-label" id={`${id}-label`}>{group.name}</span>
      <Select modal={false} value={value || null} disabled={busy} onValueChange={(next) => { if (typeof next === "string") onChoose(next); }}>
        <SelectTrigger id={`${id}-trigger`} className="catalog-bump-trigger" aria-labelledby={`${id}-label ${id}-trigger`} aria-describedby={`${id}-note`} aria-invalid={invalid || undefined}>
          <SelectValue>{(chosen: string | null) => chosen || placeholder}</SelectValue>
        </SelectTrigger>
        <SelectContent className="ship-to-list catalog-bump-list" container={host ?? undefined} alignItemWithTrigger={false} align="start" sideOffset={6}>
          {group.values.map((option) => {
            const available = open(option);
            return (
              <SelectItem key={option} value={option} disabled={!available} className="ship-to-item">
                {option}{!available && <small> Sold out</small>}
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
      <p id={`${id}-note`} className="catalog-bump-note" aria-live="polite">{note}</p>
    </div>
  );
}
