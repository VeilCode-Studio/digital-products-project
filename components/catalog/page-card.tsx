"use client";
import { ChevronDown, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { MAX_SECTIONS, siteSlug, type SitePage } from "@/lib/store-site";
import { sectionsFromPage } from "@/lib/page-sections";
import { Segmented } from "./builder-controls";
import { newSectionId } from "./section-list";

// One custom page in the studio's Pages step: its title, and either its plain text or its blocks
// (`children`, a SectionList). Switching between the two loses neither.

export function PageCard({
  page,
  open,
  onToggle,
  onChange,
  onRemove,
  onError,
  children,
}: {
  page: SitePage;
  open: boolean;
  onToggle: () => void;
  onChange: (update: Partial<SitePage>) => void;
  onRemove: () => void;
  onError: (message: string) => void;
  children: React.ReactNode;
}) {
  const blocks = !!page.sections && !page.plain;
  function choose(kind: string) {
    if (kind === "text") return onChange({ plain: true });
    if (page.sections?.length) return onChange({ plain: undefined });
    // The first time, the blocks start from the words already on the page.
    const sections = sectionsFromPage(page, newSectionId, MAX_SECTIONS);
    if (sections) onChange({ sections, plain: undefined });
    else onError(`“${page.title}” has too many headings to turn into blocks. Shorten it first, or add a new page and build it with blocks.`);
  }
  return (
    <div className={`builder-edit-card builder-page-card${open ? " is-open" : ""}`}>
      <div className="builder-edit-title">
        <button type="button" className="builder-block-toggle builder-page-toggle" aria-expanded={open} onClick={onToggle}>
          <strong>{page.title || "Untitled page"}</strong>
          <span>{open ? "Close" : blocks ? "Blocks" : "Text"}</span>
          <ChevronDown size={15} aria-hidden="true" />
        </button>
        <span>
          <Button variant="ghost" size="icon" aria-label={`Remove ${page.title}`} onClick={onRemove}>
            <Trash2 size={15} />
          </Button>
        </span>
      </div>
      {open && (
        <>
          <label>
            Page title
            <Input value={page.title} maxLength={80} onChange={(e) => onChange({ title: e.target.value, slug: siteSlug(e.target.value) })} />
          </label>
          <Segmented label="Build this page with" value={blocks ? "blocks" : "text"} items={[["text", "Plain text"], ["blocks", "Blocks"]]} onChange={choose} />
          {blocks ? (
            <>
              <p className="builder-hint">
                Your plain text is kept, so you can switch back at any time. Click any part of the preview to edit it.
              </p>
              {children}
            </>
          ) : (
            <>
              <label>
                Page content
                <Textarea rows={6} value={page.body} maxLength={12000} onChange={(e) => onChange({ body: e.target.value })} />
              </label>
              <p className="builder-hint">
                Leave a blank line between paragraphs. Start a line with <code>## </code> for a heading or <code>- </code> for a
                bullet point. Replace any starter text with your own words.
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}
