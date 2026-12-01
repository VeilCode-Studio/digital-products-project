"use client";
import { useState } from "react";
import { Check, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { SITE_TEMPLATES, TEMPLATE_KINDS, type SiteTemplate, type TemplateKind } from "@/lib/site-templates";
import { siteVariables } from "@/lib/store-site";

/** A miniature of a template, drawn from its own colours, type and shapes so it never goes stale. */
export function Miniature({ template }: { template: SiteTemplate }) {
  const { look } = template;
  return (
    <span
      className="template-mini"
      data-header={look.header}
      data-hero={look.hero}
      style={siteVariables(look) as React.CSSProperties}
      aria-hidden="true"
    >
      <span className="template-mini-bar">
        <b>{template.name}</b>
        <i />
        <i />
        <i />
      </span>
      <span className="template-mini-hero">
        <span>{template.sections[0].title}</span>
        <em />
      </span>
      <span className="template-mini-grid" style={{ gridTemplateColumns: `repeat(${look.columns}, 1fr)` }}>
        {Array.from({ length: look.columns }, (_, i) => (
          <i key={i} />
        ))}
      </span>
      <span className="template-mini-foot" />
    </span>
  );
}

export const kindLabels = (template: SiteTemplate) =>
  template.kinds.map((k) => TEMPLATE_KINDS.find(([id]) => id === k)![1]).join(" · ");

/** Asks before a design replaces the current look. Wide enough to show the design properly. */
export function TemplateConfirm({
  template,
  hasProducts,
  onCancel,
  onConfirm,
}: {
  template: SiteTemplate | null;
  hasProducts: boolean;
  onCancel: () => void;
  onConfirm: (template: SiteTemplate) => void;
}) {
  return (
    <AlertDialog open={!!template} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent className="template-dialog" positioning="viewport">
        {template && (
          <div className="template-dialog-body">
            <Miniature template={template} />
            <div className="template-dialog-copy">
              <AlertDialogHeader>
                <span className="template-dialog-kinds">{kindLabels(template)}</span>
                <AlertDialogTitle>Use the {template.name} design?</AlertDialogTitle>
                <AlertDialogDescription>{template.summary}</AlertDialogDescription>
              </AlertDialogHeader>
              <ul className="template-dialog-points">
                <li>
                  <Check size={15} aria-hidden="true" />
                  Colours, fonts and homepage blocks change to {template.name}.
                </li>
                {hasProducts && (
                  <li>
                    <Check size={15} aria-hidden="true" />
                    Your products, collections and pages stay exactly as they are.
                  </li>
                )}
                <li>
                  <Check size={15} aria-hidden="true" />
                  Starter pages are added where you don&apos;t have them yet.
                </li>
                <li>
                  <Check size={15} aria-hidden="true" />
                  Nothing goes live until you publish.
                </li>
              </ul>
            </div>
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel className="button secondary">Keep my current design</AlertDialogCancel>
          <AlertDialogAction className="button primary" onClick={() => template && onConfirm(template)}>
            <Sparkles size={15} />
            Use {template?.name}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function TemplateGallery({
  current,
  hasProducts,
  onApply,
  initialChoice,
}: {
  current?: string;
  hasProducts: boolean;
  onApply: (template: SiteTemplate) => void;
  /** A design picked in the template library: its confirmation opens straight away. */
  initialChoice?: SiteTemplate | null;
}) {
  const [kind, setKind] = useState<TemplateKind | "">("");
  const [chosen, setChosen] = useState<SiteTemplate | null>(
    initialChoice && initialChoice.id !== current ? initialChoice : null,
  );
  const list = SITE_TEMPLATES.filter((t) => !kind || t.kinds.includes(kind));
  return (
    <>
      <div className="template-kinds" role="group" aria-label="What do you sell?">
        <Button variant="outline" aria-pressed={!kind} className={!kind ? "is-selected" : ""} onClick={() => setKind("")}>
          All designs
        </Button>
        {TEMPLATE_KINDS.map(([id, label]) => (
          <Button
            key={id}
            variant="outline"
            aria-pressed={kind === id}
            className={kind === id ? "is-selected" : ""}
            onClick={() => setKind(id)}
          >
            {label}
          </Button>
        ))}
      </div>
      <div className="template-grid">
        {list.map((t) => (
          <button
            type="button"
            key={t.id}
            className={`template-card ${current === t.id ? "is-current" : ""}`}
            onClick={() => (current === t.id ? undefined : setChosen(t))}
            aria-label={`${t.name}: ${t.summary}${current === t.id ? " (in use)" : ""}`}
          >
            <Miniature template={t} />
            <span className="template-card-copy">
              <strong>
                {t.name}
                {current === t.id && (
                  <small>
                    <Check size={12} /> In use
                  </small>
                )}
              </strong>
              <span>{t.summary}</span>
              <em>{kindLabels(t)}</em>
            </span>
          </button>
        ))}
      </div>
      <TemplateConfirm
        template={chosen}
        hasProducts={hasProducts}
        onCancel={() => setChosen(null)}
        onConfirm={(t) => {
          onApply(t);
          setChosen(null);
        }}
      />
    </>
  );
}
