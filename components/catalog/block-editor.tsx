"use client";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SiteVideoPicker } from "./site-video-picker";
import { MAX_BLOCK_ITEMS, VIDEO_BLOCKS, type SiteProduct, type SiteSection, type SiteSectionItem, type StoreSite } from "@/lib/store-site";
import { SiteImagePicker } from "./site-image-picker";
import { Choice, Segmented } from "./builder-controls";

// The extra settings of a homepage block in the storefront studio: its finishing (background, spacing,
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
const HAS_BUTTON: SiteSection["type"][] = ["feature", "banner", "story", "gallery", "hero"];

/** Where a block's button or tile can lead: the menu's own targets plus any product. */
function linkTargets(site: StoreSite, products: SiteProduct[]) {
  return [
    { value: "shop", label: "Shop all products" },
    { value: "home", label: "Home page" },
    ...site.collections.map((c) => ({ value: `collection:${c.id}`, label: `Collection: ${c.name}` })),
    ...site.pages.map((p) => ({ value: `page:${p.id}`, label: `Page: ${p.title}` })),
    ...products.filter((p) => site.productIds.includes(p.id)).map((p) => ({ value: `product:${p.id}`, label: `Product: ${p.name}` })),
  ];
}

export function BlockOptions({
  section,
  site,
  products,
  update,
  imageBusy,
}: {
  section: SiteSection;
  site: StoreSite;
  products: SiteProduct[];
  update: Update;
  imageBusy: (pending: boolean) => void;
}) {
  const targets = linkTargets(site, products);
  const items = section.items ?? [];
  const spec = ITEMS[section.type];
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
      {HAS_PHOTO.includes(section.type) && (
        <SiteImagePicker
          label={section.type === "story" ? "Photo beside your story (optional)" : section.type === "banner" ? "Background photo (optional)" : "Photo"}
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
            <p className="builder-hint">Only use words real customers gave you. This block stays hidden until it has a quote.</p>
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
            {textLink ? "Link text" : "Button label"} {section.type !== "feature" && <span className="optional">optional</span>}
            <Input
              maxLength={40}
              value={section.button?.label ?? ""}
              placeholder={textLink ? "Read our full story" : section.type === "hero" ? "Shop the collection" : "Shop now"}
              onChange={(e) => update({ button: e.target.value ? { label: e.target.value, target: section.button?.target ?? "shop" } : null })}
            />
          </label>
          {section.button && (
            <Choice label={textLink ? "Link opens" : "Button opens"} value={section.button.target} items={targets} onChange={(target) => update({ button: { ...section.button!, target } })} />
          )}
        </div>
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
