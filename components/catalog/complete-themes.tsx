"use client";
import { useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Eye, Images, LoaderCircle, Package, Rows3, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { COMPLETE_THEMES, themePhotoUrl, type CompleteTheme } from "@/lib/complete-themes";
import { findTemplate } from "@/lib/site-templates";

/** Complete themes in the template library: a finished storefront with photos and sample products. */
export function CompleteThemes({ inUse }: { inUse: Record<string, string[]> }) {
  const router = useRouter();
  const [chosen, setChosen] = useState<CompleteTheme | null>(null);
  const [pending, setPending] = useState(false);

  const install = async () => {
    if (!chosen) return;
    setPending(true);
    try {
      const response = await fetch("/api/admin/themes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme: chosen.id }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.editorUrl) throw new Error(data.error || "The theme couldn't be installed. Please try again.");
      toast.success(`${chosen.name} is ready to edit`, { description: `${data.products} sample products added as drafts.` });
      router.push(data.editorUrl);
    } catch (failure) {
      toast.error((failure as Error).message);
      setPending(false);
    }
  };

  return (
    <>
      <div className="complete-theme-grid">
        {COMPLETE_THEMES.map((theme) => {
          const look = findTemplate(theme.template)?.look;
          const pages = findTemplate(theme.template)?.pages.length ?? 0;
          return (
            <article key={theme.id} className="complete-theme-card">
              <a
                className="complete-theme-cover"
                href={`/theme-preview/${theme.id}`}
                target="_blank"
                rel="noreferrer"
                aria-label={`Preview the ${theme.name} theme`}
              >
                <Image src={themePhotoUrl(theme, theme.cover)} alt="" fill sizes="(max-width: 760px) 92vw, 33vw" />
                <span className="complete-theme-kind">{theme.kind}</span>
                <span className="complete-theme-peek"><Eye size={15} aria-hidden="true" />Preview</span>
              </a>
              <div className="complete-theme-strip" aria-hidden="true">
                {theme.products.slice(0, 4).map((product) => (
                  <span key={product.key}>
                    <Image src={themePhotoUrl(theme, product.photos[0])} alt="" fill sizes="80px" />
                  </span>
                ))}
              </div>
              <div className="complete-theme-copy">
                <div className="complete-theme-title">
                  <h2>{theme.name}</h2>
                  {look && (
                    <span className="complete-theme-swatches" aria-hidden="true">
                      {[look.background, look.surface, look.accent, look.text].map((colour) => (
                        <i key={colour} style={{ background: colour }} />
                      ))}
                    </span>
                  )}
                </div>
                <p>{theme.summary}</p>
                <ul className="complete-theme-includes">
                  <li><Package size={14} aria-hidden="true" />{theme.products.length} sample products</li>
                  <li><Images size={14} aria-hidden="true" />{theme.products.reduce((n, p) => n + p.photos.length, 0)} product photos</li>
                  <li><Rows3 size={14} aria-hidden="true" />{theme.collections.length} collections, {pages} pages</li>
                </ul>
                {inUse[theme.template]?.length > 0 && (
                  <small className="template-library-used">
                    <Check size={13} aria-hidden="true" />
                    In use on {inUse[theme.template].join(", ")}
                  </small>
                )}
                <div className="complete-theme-actions">
                  <Button className="button primary" onClick={() => setChosen(theme)}>
                    <Sparkles size={15} />
                    Use this theme
                  </Button>
                  <a className="button secondary" href={`/theme-preview/${theme.id}`} target="_blank" rel="noreferrer">
                    <Eye size={15} aria-hidden="true" />
                    Preview
                  </a>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <AlertDialog open={!!chosen} onOpenChange={(open) => { if (!open && !pending) setChosen(null); }}>
        <AlertDialogContent positioning="viewport" className="complete-theme-dialog">
          {chosen && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>Start a storefront with {chosen.name}?</AlertDialogTitle>
                <AlertDialogDescription>
                  This creates a new draft storefront called &ldquo;{chosen.storeName}&rdquo;, fully designed and filled in. Your other
                  storefronts and products aren&apos;t touched.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <ul className="complete-theme-steps">
                <li><Check size={15} aria-hidden="true" />{chosen.products.length} sample products, each with its photos, price and options, saved as drafts</li>
                <li><Check size={15} aria-hidden="true" />Collections, homepage blocks, menu and starter pages, ready to edit</li>
                <li><Check size={15} aria-hidden="true" />Every photo is yours to swap in the studio and product editor</li>
              </ul>
              <p className="complete-theme-note">
                The sample products are examples. Replace the names, photos, prices and details with your own before you publish
                them. Nothing goes live until you do.
              </p>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={pending}>Not now</AlertDialogCancel>
                <Button onClick={install} disabled={pending}>
                  {pending ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}
                  {pending ? "Setting up your store…" : `Create ${chosen.storeName}`}
                </Button>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
