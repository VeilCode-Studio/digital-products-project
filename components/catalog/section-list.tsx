"use client";
import { ReviewPicker, useUsableReviews } from "../review-picker";
import { OWN_SHOP } from "@/lib/email-automations-shared";
import { SignUpFollowUp } from "@/components/sign-up-follow-up";
import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { adaptSection, headingWords, MAX_SECTIONS, type SiteProduct, type SiteSection, type StoreSite } from "@/lib/store-site";
import { BlockOptions, HeadingOptions } from "./block-editor";
import { SaveBlockButton, SavedBlockLibrary } from "./saved-blocks";

// The studio's editor for a stack of section blocks: switch on or off, reorder, edit, remove and add.
// The homepage and every custom page with blocks use this same list.

/** Plain-language names and help for each block. */
export const BLOCKS: Record<
  SiteSection["type"],
  { name: string; help: string; title: string; text: string; rows?: number; removable?: boolean; example?: [string, string] }
> = {
  hero: { name: "Welcome banner", help: "The first thing visitors see: a short headline, one line about you and your best photo.", title: "Headline", text: "Short line under the headline", example: ["A headline for this page", ""] },
  collections: { name: "Collections", help: "Picture tiles that open each collection. Shows once you have collections.", title: "Heading", text: "Supporting words (optional)", example: ["Find your favorites", ""] },
  products: { name: "Products", help: "Your featured products. If you haven't chosen any, your newest products appear.", title: "Heading", text: "Supporting words (optional)", example: ["A few of our favourites", ""] },
  story: { name: "Your story", help: "A few warm lines about who you are. Hidden until you write something.", title: "Heading", text: "Your story", rows: 4, removable: true, example: ["Our story", ""] },
  values: { name: "Promises", help: "Short reasons to buy from you, like “Free shipping” or “Handmade”. One per line, up to six.", title: "Heading (optional)", text: "Promises, one per line", rows: 4, removable: true, example: ["Why shop with us", "Free shipping\nEasy returns\nSecure checkout"] },
  banner: { name: "Colour banner", help: "A bold block in your accent colour with a Shop now button. Great for offers and launches.", title: "Headline", text: "Supporting words", removable: true, example: ["New arrivals are here", "Be the first to try our latest products."] },
  newsletter: { name: "Newsletter sign-up", help: "Lets visitors join your email list. They get an email to confirm first, and new subscribers show up under Subscribers.", title: "Heading", text: "Why join (optional)", removable: true, example: ["Join our newsletter", "Be the first to hear about new products and offers."] },
  quote: { name: "Customer quote", help: "Real words from a real customer build trust. Choose a buyer's published review, or paste a quote you were given.", title: "The quote", text: "Who said it", rows: 3, removable: true, example: ["", ""] },
  feature: { name: "Photo with text", help: "A big photo beside a heading, a few lines and a button. Great for a hero product, a material or a promise.", title: "Heading", text: "Words beside the photo", rows: 4, removable: true, example: ["Made to last", "Tell shoppers what makes this special, in two or three sentences."] },
  gallery: { name: "Photo gallery", help: "A grid or mosaic of photos, each with an optional caption and link. Use it as a lookbook or to show products in real life.", title: "Heading (optional)", text: "Supporting words (optional)", removable: true, example: ["Get the look", ""] },
  spotlight: { name: "Product spotlight", help: "One product, big: its photos, price and an Add to bag button right on the page.", title: "Heading (optional)", text: "Why it's special (optional)", rows: 3, removable: true, example: ["Our best seller", ""] },
  testimonials: { name: "Customer quotes", help: "Buyers' reviews and other real quotes side by side. Hidden until you add one.", title: "Heading", text: "Supporting words (optional)", removable: true, example: ["What customers say", ""] },
  faq: { name: "Questions and answers", help: "Answer the questions people ask before buying: delivery, sizing, care. Answers open when tapped.", title: "Heading", text: "Supporting words (optional)", removable: true, example: ["Questions, answered", ""] },
  stats: { name: "Numbers", help: "Three or four short facts in big type, like “12 years” or “Made in Lisbon”. Only use true ones.", title: "Heading (optional)", text: "Supporting words (optional)", removable: true, example: ["", ""] },
};
const HOME_ADDABLE = ["feature", "gallery", "spotlight", "testimonials", "faq", "stats", "values", "banner", "quote", "newsletter", "story"] as const;
const PAGE_ADDABLE = ["hero", "feature", "story", "values", "products", "collections", "gallery", "spotlight", "testimonials", "faq", "stats", "banner", "quote", "newsletter"] as const;

export const newSectionId = (type: string) => `${type}-${crypto.randomUUID().slice(0, 8)}`;

/** Removes a block, and any link on the page that scrolled to it. */
function withoutSection(sections: SiteSection[], id: string): SiteSection[] {
  const gone = `section:${id}`;
  return sections
    .filter((s) => s.id !== id)
    .map((s) => ({
      ...s,
      ...(s.link?.target === gone ? { link: null } : {}),
      ...(s.button?.target === gone ? { button: { ...s.button, target: "shop" } } : {}),
      ...(s.items?.some((item) => item.target === gone) ? { items: s.items.map((item) => (item.target === gone ? { ...item, target: null } : item)) } : {}),
    }));
}

/** Keeps the same words in italic while the heading around them is typed. */
export function keepItalicWords(before: string, after: string, positions: number[] | undefined) {
  if (!positions?.length) return undefined;
  const a = headingWords(before), b = headingWords(after);
  let start = 0, end = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const kept = positions
    .map((i) => (a.length === b.length || i < start ? i : i >= a.length - end ? i + b.length - a.length : i < b.length - end ? i : -1))
    .filter((i) => i >= 0 && i < b.length);
  return kept.length ? kept : undefined;
}

export function SectionList({
  sections,
  onChange,
  site,
  products,
  imageBusy,
  openBlock,
  setOpenBlock,
  onAdded,
  onError,
  page = false,
  storefrontId,
}: {
  sections: SiteSection[];
  onChange: (sections: SiteSection[]) => void;
  site: StoreSite;
  products: SiteProduct[];
  imageBusy: (busy: boolean) => void;
  openBlock: string | null;
  setOpenBlock: (id: string | null) => void;
  /** A block was added: open it and scroll to it. */
  onAdded: (id: string) => void;
  onError: (message: string) => void;
  /** A custom page rather than the homepage: every block can be added and removed. */
  page?: boolean;
  /** The storefront being built; none for the workspace's own shop. */
  storefrontId?: string;
}) {
  const update = (id: string, change: Partial<SiteSection>) => onChange(sections.map((s) => (s.id === id ? { ...s, ...change } : s)));
  const move = (index: number, by: number) => {
    const next = [...sections];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    onChange(next);
  };
  const add = (section: SiteSection) => {
    onChange([...sections, section]);
    onAdded(section.id);
  };
  const usable = useUsableReviews(sections.some((s) => s.type === "quote" || s.type === "testimonials"));
  const has = (type: SiteSection["type"]) => sections.some((s) => s.type === type);
  // The homepage has one story; a page has one opening block.
  const single = page ? "hero" : "story";
  const addable = (page ? PAGE_ADDABLE : HOME_ADDABLE).filter((type) => type !== single || !has(single));
  return (
    <>
      {sections.map((s, index) => {
        const block = BLOCKS[s.type], open = openBlock === s.id;
        return (
          <div className={`builder-edit-card${open ? " is-open" : ""}`} key={s.id} id={`builder-section-${s.id}`}>
            <div className="builder-edit-title">
              <label className="builder-check">
                <Checkbox checked={s.enabled} onCheckedChange={(enabled) => update(s.id, { enabled: enabled === true })} />
                <strong>{block.name}</strong>
              </label>
              <button type="button" className="builder-block-toggle" aria-expanded={open} onClick={() => setOpenBlock(open ? null : s.id)}>
                <span>{open ? "Close" : s.review ? "A buyer's review" : s.title || s.text.split(/\n/)[0] || "Edit"}</span>
                <ChevronDown size={15} aria-hidden="true" />
              </button>
              <span>
                {(page || block.removable) && (
                  <Button size="icon" variant="ghost" aria-label={`Remove the ${block.name} block`} onClick={() => onChange(withoutSection(sections, s.id))}>
                    <Trash2 size={14} />
                  </Button>
                )}
                <Button size="icon" variant="ghost" aria-label={`Move ${block.name} up`} disabled={!index} onClick={() => move(index, -1)}>
                  <ArrowUp size={14} />
                </Button>
                <Button size="icon" variant="ghost" aria-label={`Move ${block.name} down`} disabled={index === sections.length - 1} onClick={() => move(index, 1)}>
                  <ArrowDown size={14} />
                </Button>
              </span>
            </div>
            {open && <p className="builder-block-help">{block.help}</p>}
            {open && !s.enabled && <p className="builder-hint">This block is hidden. Tick it to show and edit it.</p>}
            {s.enabled && open && s.type === "newsletter" && <SignUpFollowUp shops={[storefrontId ?? OWN_SHOP]} />}
            {s.enabled && open && (
              <>
                {s.type === "quote" && <ReviewPicker usable={usable} allowed={(review) => site.productIds.includes(review.productId)} value={s.review ?? null}
                  onChange={(review) => update(s.id, review ? { review, title: "", text: "" } : { review: undefined })} />}
                {!s.review && <label>
                  {block.title}
                  {s.type === "quote" ? (
                    <Textarea
                      maxLength={160}
                      rows={3}
                      value={s.title}
                      placeholder="Paste a customer's own words"
                      onChange={(e) => update(s.id, { title: e.target.value })}
                    />
                  ) : (
                    <Input
                      maxLength={160}
                      value={s.title}
                      onChange={(e) => update(s.id, { title: e.target.value, italicWords: keepItalicWords(s.title, e.target.value, s.italicWords) })}
                    />
                  )}
                </label>}
                {s.type === "hero" && s.title.length > 48 && (
                  <p className="builder-warn">Short headlines look best. Try to keep it under 48 characters.</p>
                )}
                <HeadingOptions section={s} site={site} page={page} update={(change) => update(s.id, change)} />
                {!s.review && !(s.type === "values" && s.layout === "columns") && (
                  <label>
                    {block.text}
                    <Textarea
                      maxLength={1800}
                      rows={block.rows ?? 2}
                      value={s.text}
                      placeholder={s.type === "values" ? "Free shipping\nEasy returns" : undefined}
                      onChange={(e) => update(s.id, { text: e.target.value })}
                    />
                  </label>
                )}
                <BlockOptions
                  section={s}
                  siblings={sections.filter((x) => x.id !== s.id).map((x) => ({ id: x.id, name: x.title || BLOCKS[x.type].name }))}
                  site={site}
                  products={products}
                  page={page}
                  update={(change) => update(s.id, change)}
                  imageBusy={imageBusy}
                />
                {!s.review && <SaveBlockButton section={s} defaultName={block.name} />}
              </>
            )}
          </div>
        );
      })}
      <SavedBlockLibrary
        names={Object.fromEntries(Object.entries(BLOCKS).map(([type, block]) => [type, block.name])) as Record<SiteSection["type"], string>}
        canAdd={sections.length < MAX_SECTIONS}
        onAdd={(saved) => {
          if (saved.type === single && has(single)) {
            onError(
              page
                ? "This page already has a welcome banner. Remove it first to add your saved one."
                : "This storefront already has a story block. Remove it first to add your saved one.",
            );
            return;
          }
          add(adaptSection(saved, site, newSectionId(saved.type)));
        }}
      />
      {sections.length < MAX_SECTIONS && (
        <div className="builder-add-blocks">
          <h3>Add a block</h3>
          <div>
            {addable.map((type) => (
              <Button
                key={type}
                variant="outline"
                onClick={() => {
                  const [title, text] = BLOCKS[type].example ?? ["", ""];
                  add({ id: newSectionId(type), type, enabled: true, title, text });
                }}
              >
                <Plus size={15} />
                <span>
                  <strong>{BLOCKS[type].name}</strong>
                  <small>{BLOCKS[type].help}</small>
                </span>
              </Button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
