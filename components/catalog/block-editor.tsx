"use client";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SiteVideoPicker } from "./site-video-picker";
import { HEADING_BLOCKS, headingWords, LINK_BLOCKS, MAX_BLOCK_ITEMS, POLICY_PAGES, VIDEO_BLOCKS, type SiteProduct, type SiteSection, type SiteSectionItem, type StoreSite } from "@/lib/store-site";
import { SiteImagePicker } from "./site-image-picker";
import { Choice, Segmented } from "./builder-controls";
import { ReviewPicker, useUsableReviews } from "../review-picker";

// The extra settings of a section block in the storefront studio: its finishing (background, spacing,
// alignment) and the content that only some blocks have (a photo, a button, a product, repeating items).

type Update = (update: Partial<SiteSection>) => void;

/** What each repeating block's items hold, in plain words. */
const ITEMS: Partial<Record<SiteSection["type"], { noun: string; title: string; text: string; photo?: "required" | "optional"; link?: boolean; rows?: number }>> = {
  gallery: { noun: "photo", title: "Caption (optional)", text: "Small print under the caption (optional)", photo: "required", link: true },
  testimonials: { noun: "quote", title: "Customer's name", text: "What they said (their own words only)", photo: "optional", rows: 3 },
  faq: { noun: "question", title: "Question", text: "Answer", rows: 3 },
  stats: { noun: "number", title: "Number or fact, like “12 years”", text: "What it means, like “making furniture”" },
};
const HAS_PHOTO: SiteSection["type"][] = ["story", "banner", "feature"];
const HAS_BUTTON: SiteSection["type"][] = ["feature", "banner", "story", "gallery", "hero", "products"];
const VALUES: (typeof ITEMS)[keyof typeof ITEMS] = { noun: "value", title: "Value, like “Care”", text: "A short line about it" };

/** Where a block's button or tile can lead: the menu's own targets, any product, the policy pages, or another block on the page. */
function linkTargets(site: StoreSite, products: SiteProduct[], siblings: { id: string; name: string }[]) {
  return [
    { value: "shop", label: "Shop all products" },
    { value: "home", label: "Home page" },
    ...site.collections.map((c) => ({ value: `collection:${c.id}`, label: `Collection: ${c.name}` })),
    ...site.pages.map((p) => ({ value: `page:${p.id}`, label: `Page: ${p.title}` })),
    ...products.filter((p) => site.productIds.includes(p.id)).map((p) => ({ value: `product:${p.id}`, label: `Product: ${p.name}` })),
    ...Object.entries(POLICY_PAGES).map(([page, label]) => ({ value: `policy:${page}`, label: `Help: ${label}` })),
    ...siblings.map((s) => ({ value: `section:${s.id}`, label: `Scroll to: ${s.name}` })),
  ];
}

/** The small label above a heading, and the words of it set in italic. Folded away until it's wanted. */
export function HeadingOptions({ section, site, page, update }: { section: SiteSection; site: StoreSite; page: boolean; update: Update }) {
  if (!HEADING_BLOCKS.includes(section.type)) return null;
  const words = headingWords(section.title), italic = section.italicWords ?? [];
  const own = page ? "" : section.type === "story" ? "Our story" : section.type === "hero" ? "Your store name" : "";
  return (
    <details className="block-style">
      <summary>Heading style</summary>
      <label>
        Small label above the heading <span className="optional">optional</span>
        <Input maxLength={60} value={section.label ?? ""} placeholder={own || "Why we exist"} onChange={(e) => update({ label: e.target.value || undefined })} />
      </label>
      {words.length > 0 && (
        <div className="block-words" role="group" aria-label="Words in italic">
          <span>Tap words to set them in italic</span>
          <div>
            {words.map((word, i) => (
              <button
                key={i}
                type="button"
                aria-pressed={italic.includes(i)}
                onClick={() => {
                  const next = italic.includes(i) ? italic.filter((x) => x !== i) : [...italic, i].sort((a, b) => a - b);
                  update({ italicWords: next.length ? next : undefined });
                }}
              >
                {word}
              </button>
            ))}
          </div>
        </div>
      )}
      {italic.length > 0 && (
        <Segmented
          label="Italic colour"
          value={section.italicColor === "second" && !site.look.accent2 ? "accent" : (section.italicColor ?? "accent")}
          items={[["accent", "Accent"], ...(site.look.accent2 ? [["second", "Second accent"] as [string, string]] : []), ["text", "Same as heading"]]}
          onChange={(color) => update({ italicColor: color === "accent" ? undefined : (color as SiteSection["italicColor"]) })}
        />
      )}
    </details>
  );
}

export function BlockOptions({
  section,
  siblings,
  site,
  products,
  page = false,
  update,
  imageBusy,
}: {
  section: SiteSection;
  /** The other blocks on the same page, which a link can scroll to. */
  siblings: { id: string; name: string }[];
  /** On a custom page the hero has its own photo; the homepage's is set above its blocks. */
  page?: boolean;
  site: StoreSite;
  products: SiteProduct[];
  update: Update;
  imageBusy: (pending: boolean) => void;
}) {
  const usable = useUsableReviews(section.type === "testimonials");
  const targets = linkTargets(site, products, siblings);
  const items = section.items ?? [];
  const columns = section.type === "values" && section.layout === "columns";
  const spec = columns ? VALUES : ITEMS[section.type];
  const setItem = (index: number, change: Partial<SiteSectionItem>) =>
    update({ items: items.map((item, i) => (i === index ? { ...item, ...change } : item)) });
  const moveItem = (from: number, to: number) => {
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    update({ items: next });
  };
  const textLink = section.type === "story" && section.layout === "editorial";
  const members = products.filter((p) => site.productIds.includes(p.id));

  return (
    <div className="block-options">
      {section.type === "story" && (
        <>
          <Segmented
            label="Style"
            value={section.layout === "editorial" ? "editorial" : "classic"}
            items={[["classic", "Classic"], ["editorial", "Editorial"]]}
            onChange={(layout) => update({ layout: layout === "editorial" ? "editorial" : undefined })}
          />
          {section.layout === "editorial" && (
            <p className="builder-hint">An arched photo on the right, a thin line beside the heading, and a text link instead of a button.</p>
          )}
        </>
      )}
      {section.type === "hero" && (
        <Segmented
          label="Photo"
          value={section.layout ?? (page ? "right" : "store")}
          items={[...(page ? [] : [["store", "Your store's style"] as [string, string]]), ["left", "On the left"], ["right", "On the right"]]}
          onChange={(layout) => update({ layout: layout === "store" ? undefined : (layout as SiteSection["layout"]) })}
        />
      )}
      {section.type === "values" && (
        <Segmented
          label="Style"
          value={columns ? "columns" : "ticks"}
          items={[["ticks", "Ticks"], ["columns", "Columns"]]}
          onChange={(style) =>
            update(
              style === "columns"
                ? {
                    layout: "columns",
                    // The first time, each promise becomes a column.
                    ...(items.length ? {} : { items: section.text.split("\n").filter((line) => line.trim()).slice(0, 4).map((title) => ({ title: title.trim(), text: "" })) }),
                  }
                : { layout: undefined },
            )
          }
        />
      )}
      {section.type === "products" && (
        <>
          <Segmented
            label="Style"
            value={section.layout === "simple" ? "simple" : "cards"}
            items={[["cards", "Shop cards"], ["simple", "Photo and name"]]}
            onChange={(style) => update({ layout: style === "simple" ? "simple" : undefined })}
          />
          {section.layout === "simple" && <p className="builder-hint">Each product shows its photo, name and a “View product” link, without a price.</p>}
          <details className="block-style">
            <summary>
              {section.productIds?.length ? `${section.productIds.length} chosen ${section.productIds.length === 1 ? "product" : "products"}` : "Choose products"}
            </summary>
            <p className="builder-hint">
              Up to 12, shown in the order you tick them. With none ticked, {section.layout === "simple" ? "your first three featured products" : "your featured products"} appear.
            </p>
            <div className="builder-product-picker">
              {members.map((p) => {
                const chosen = section.productIds ?? [], on = chosen.includes(p.id);
                return (
                  <label key={p.id}>
                    <Checkbox
                      checked={on}
                      disabled={!on && chosen.length >= 12}
                      onCheckedChange={() => {
                        const next = on ? chosen.filter((x) => x !== p.id) : [...chosen, p.id];
                        update({ productIds: next.length ? next : undefined });
                      }}
                    />
                    <span>{p.image && <Image src={p.image} alt="" width={64} height={76} unoptimized />}</span>
                    <span>
                      <strong>{p.name}</strong>
                      <small>{on ? `Number ${chosen.indexOf(p.id) + 1}` : p.draft ? "Draft" : "Published"}</small>
                    </span>
                  </label>
                );
              })}
            </div>
          </details>
        </>
      )}
      {(HAS_PHOTO.includes(section.type) || (page && section.type === "hero")) && (
        <SiteImagePicker
          label={section.type === "story" ? "Photo beside your story (optional)" : section.type === "banner" ? "Background photo (optional)" : section.type === "hero" ? "Photo (without one, your homepage photo shows)" : "Photo"}
          onPendingChange={imageBusy}
          value={section.imagePath ?? null}
          onChange={(imagePath) => update({ imagePath })}
        />
      )}
      {VIDEO_BLOCKS.includes(section.type) && (
        <SiteVideoPicker
          label="Video (optional)"
          hint={
            section.type === "hero"
              ? "A short silent loop plays in place of your homepage photograph, which shows while it loads. MP4 or WebM, up to 25 MB; 5 to 15 seconds works best."
              : "A short silent loop plays in place of the photo, which shows while it loads. MP4 or WebM, up to 25 MB; 5 to 15 seconds works best."
          }
          onPendingChange={imageBusy}
          value={section.videoPath ?? null}
          onChange={(videoPath) => update({ videoPath })}
        />
      )}
      {section.type === "feature" && (
        <Segmented
          label="Photo side"
          value={section.layout === "right" ? "right" : "left"}
          items={[["left", "Left"], ["right", "Right"]]}
          onChange={(layout) => update({ layout: layout as SiteSection["layout"] })}
        />
      )}
      {section.type === "gallery" && (
        <Segmented
          label="Arrangement"
          value={section.layout === "mosaic" ? "mosaic" : "grid"}
          items={[["grid", "Even grid"], ["mosaic", "Mosaic"]]}
          onChange={(layout) => update({ layout: layout as SiteSection["layout"] })}
        />
      )}
      {section.type === "spotlight" && (
        <Choice
          label="Product to show"
          value={section.productId ?? ""}
          items={[{ value: "", label: "Your first featured product" }, ...members.map((p) => ({ value: p.id, label: p.name }))]}
          onChange={(productId) => update({ productId: productId || null })}
        />
      )}

      {spec && (
        <div className="block-items">
          <h4>
            {items.length} {items.length === 1 ? spec.noun : `${spec.noun}s`}
          </h4>
          {section.type === "testimonials" && (
            <p className="builder-hint">Choose buyers&apos; published reviews, or paste words real customers gave you. Only reviews you choose carry the “Verified purchase” mark. This block stays hidden until it has a quote.</p>
          )}
          {items.map((item, index) => (
            <div className="block-item" key={index}>
              <div className="block-item-head">
                <strong>
                  {spec.noun[0].toUpperCase() + spec.noun.slice(1)} {index + 1}
                </strong>
                <span>
                  <Button size="icon" variant="ghost" aria-label={`Move ${spec.noun} ${index + 1} up`} disabled={index === 0} onClick={() => moveItem(index, index - 1)}>
                    <ArrowUp size={14} />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label={`Move ${spec.noun} ${index + 1} down`} disabled={index === items.length - 1} onClick={() => moveItem(index, index + 1)}>
                    <ArrowDown size={14} />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label={`Remove ${spec.noun} ${index + 1}`} onClick={() => update({ items: items.filter((_, i) => i !== index) })}>
                    <X size={14} />
                  </Button>
                </span>
              </div>
              {section.type === "testimonials" && <ReviewPicker usable={usable} allowed={(review) => site.productIds.includes(review.productId)} value={item.review ?? null}
                onChange={(review) => setItem(index, review ? { review, title: "", text: "", imagePath: undefined } : { review: undefined })} />}
              {item.review ? null : <>
              {spec.photo && (
                <SiteImagePicker
                  label={spec.photo === "required" ? "Photo" : "Photo (optional)"}
                  onPendingChange={imageBusy}
                  value={item.imagePath ?? null}
                  onChange={(imagePath) => setItem(index, { imagePath })}
                />
              )}
              <label>
                {spec.title}
                <Input maxLength={160} value={item.title} onChange={(e) => setItem(index, { title: e.target.value })} />
              </label>
              <label>
                {spec.text}
                <Textarea maxLength={1000} rows={spec.rows ?? 2} value={item.text} onChange={(e) => setItem(index, { text: e.target.value })} />
              </label>
              {spec.link && (
                <Choice
                  label="Opens (optional)"
                  value={item.target ?? ""}
                  items={[{ value: "", label: "Nothing, just the photo" }, ...targets]}
                  onChange={(target) => setItem(index, { target: target || null })}
                />
              )}
              </>}
            </div>
          ))}
          {items.length < MAX_BLOCK_ITEMS && (
            <Button variant="outline" className="block-add-item" onClick={() => update({ items: [...items, { title: "", text: "" }] })}>
              <Plus size={15} />
              Add a {spec.noun}
            </Button>
          )}
        </div>
      )}

      {HAS_BUTTON.includes(section.type) && (
        <div className="block-button">
          <label>
            {textLink ? "Link text" : section.type === "products" ? "Button under the products" : "Button label"} {section.type !== "feature" && <span className="optional">optional</span>}
            <Input
              maxLength={40}
              value={section.button?.label ?? ""}
              placeholder={textLink ? "Read our full story" : section.type === "hero" ? "Shop the collection" : section.type === "products" ? "Shop all" : "Shop now"}
              onChange={(e) => update({ button: e.target.value ? { label: e.target.value, target: section.button?.target ?? "shop" } : null })}
            />
          </label>
          {section.button && (
            <Choice label={textLink ? "Link opens" : "Button opens"} value={section.button.target} items={targets} onChange={(target) => update({ button: { ...section.button!, target } })} />
          )}
        </div>
      )}

      {LINK_BLOCKS.includes(section.type) && (
        <div className="block-button">
          <label>
            {textLink ? "Second text link" : "Text link"} <span className="optional">optional</span>
            <Input
              maxLength={60}
              value={section.link?.label ?? ""}
              placeholder="Why we make these"
              onChange={(e) => update({ link: e.target.value ? { label: e.target.value, target: section.link?.target ?? "shop" } : null })}
            />
          </label>
          {section.link && (
            <Choice label="Text link opens" value={section.link.target} items={targets} onChange={(target) => update({ link: { ...section.link!, target } })} />
          )}
        </div>
      )}
      {section.type === "feature" && (
        <label>
          Smaller text under the words <span className="optional">optional</span>
          <Textarea maxLength={400} rows={2} value={section.note ?? ""} onChange={(e) => update({ note: e.target.value || undefined })} />
        </label>
      )}

      <details className="block-style">
        <summary>Style this block</summary>
        <Segmented
          label="Background"
          value={section.tone ?? "plain"}
          items={[["plain", "Page"], ["soft", "Soft"], ["accent", "Accent"], ["dark", "Dark"]]}
          onChange={(tone) => update({ tone: tone === "plain" ? undefined : (tone as SiteSection["tone"]) })}
        />
        <Segmented
          label="Spacing"
          value={section.spacing ?? "normal"}
          items={[["compact", "Compact"], ["normal", "Normal"], ["roomy", "Roomy"]]}
          onChange={(spacing) => update({ spacing: spacing === "normal" ? undefined : (spacing as SiteSection["spacing"]) })}
        />
        {section.type === "newsletter" && (
          <label>
            Small print (optional)
            <Input maxLength={160} value={section.note ?? ""} placeholder="Monthly notes. Unsubscribe anytime." onChange={(e) => update({ note: e.target.value || undefined })} />
          </label>
        )}
        <Segmented
          label="Text"
          value={section.align ?? "left"}
          items={[["left", "Left"], ["center", "Centred"]]}
          onChange={(align) => update({ align: align === "left" ? undefined : (align as SiteSection["align"]) })}
        />
        <Segmented
          label="Show on"
          value={section.show ?? "all"}
          items={[["all", "Every screen"], ["desktop", "Computers"], ["mobile", "Phones"]]}
          onChange={(show) => update({ show: show === "all" ? undefined : (show as SiteSection["show"]) })}
        />
        {section.show && (
          <p className="builder-hint">
            {section.show === "mobile"
              ? "Shoppers on computers and tablets won't see this block. Switch the preview to a phone to check it."
              : "Shoppers on phones won't see this block. Pair it with a phone-only block to show them something else."}
          </p>
        )}
      </details>
    </div>
  );
}
