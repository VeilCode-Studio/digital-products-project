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
function Miniature({ template }: { template: SiteTemplate }) {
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

export function TemplateGallery({
  current,
  hasProducts,
  onApply,
}: {
  current?: string;
  hasProducts: boolean;
  onApply: (template: SiteTemplate) => void;
}) {
  const [kind, setKind] = useState<TemplateKind | "">("");
  const [chosen, setChosen] = useState<SiteTemplate | null>(null);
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
              <em>{t.kinds.map((k) => TEMPLATE_KINDS.find(([id]) => id === k)![1]).join(" · ")}</em>
            </span>
          </button>
        ))}
      </div>
      <AlertDialog open={!!chosen} onOpenChange={(open) => !open && setChosen(null)}>
        <AlertDialogContent className="template-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Use the {chosen?.name} design?</AlertDialogTitle>
            <AlertDialogDescription>
              Your colours, fonts and homepage blocks change to {chosen?.name}.{" "}
              {hasProducts ? "Your products, collections and pages stay exactly as they are. " : ""}
              Starter pages are added where you don&apos;t have them yet. Nothing goes live until you publish.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {chosen && <Miniature template={chosen} />}
          <AlertDialogFooter>
            <AlertDialogCancel className="button secondary">Keep my current design</AlertDialogCancel>
            <AlertDialogAction
              className="button primary"
              onClick={() => {
                if (chosen) onApply(chosen);
                setChosen(null);
              }}
            >
              <Sparkles size={15} />
              Use {chosen?.name}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
