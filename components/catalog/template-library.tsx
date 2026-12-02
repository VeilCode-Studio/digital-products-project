"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, LayoutTemplate, Paintbrush, Sparkles, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { SITE_TEMPLATES, TEMPLATE_KINDS, type SiteTemplate, type TemplateKind } from "@/lib/site-templates";
import { THEMES, THEME_TOKENS, type ThemeId } from "@/lib/store-themes";
import { Miniature, kindLabels } from "./template-gallery";
import { CreateStorefrontButton } from "./storefront-actions";
import { CompleteThemes } from "./complete-themes";
import { COMPLETE_THEMES } from "@/lib/complete-themes";

export type LibraryStorefront = { id: string; name: string; template?: string; live: boolean };
type Tab = "themes" | "storefronts" | "products";

/** A single-product store page in miniature: header, product photo, title, price and buy button. */
function ThemeMiniature({ theme }: { theme: ThemeId }) {
  const t = THEME_TOKENS[theme];
  return (
    <span
      className="theme-mini"
      aria-hidden="true"
      style={
        {
          "--tm-bg": t.bg,
          "--tm-surface": t.surface,
          "--tm-alt": t.surfaceAlt,
          "--tm-text": t.text,
          "--tm-muted": t.muted,
          "--tm-border": t.border,
          "--tm-accent": t.accent,
          "--tm-radius": t.radius,
          "--tm-button": t.buttonRadius,
        } as React.CSSProperties
      }
    >
      <span className="theme-mini-bar">
        <b style={{ fontWeight: t.headingWeight }}>{t.label}</b>
        <i />
      </span>
      <span className="theme-mini-hero">
        <span className="theme-mini-photo">
          <em />
        </span>
        <span className="theme-mini-copy">
          <strong style={{ fontWeight: t.headingWeight, letterSpacing: t.headingTracking }}>Aa</strong>
          <i />
          <i />
          <span className="theme-mini-buy" />
          <span className="theme-mini-chips">
            <i />
            <i />
            <i />
          </span>
        </span>
      </span>
    </span>
  );
}

export function TemplateLibrary({
  storefronts,
  storefrontsEnabled,
  initialTab,
}: {
  storefronts: LibraryStorefront[];
  storefrontsEnabled: boolean;
  initialTab?: Tab;
}) {
  const [tab, setTab] = useState<Tab>(storefrontsEnabled ? (initialTab ?? "themes") : "products");
  const [kind, setKind] = useState<TemplateKind | "">("");
  const [chosen, setChosen] = useState<SiteTemplate | null>(null);
  const designs = SITE_TEMPLATES.filter((t) => !kind || t.kinds.includes(kind));
  const usedBy = (id: string) => storefronts.filter((s) => s.template === id);
  const pickTab = (next: Tab) => {
    setTab(next);
    try {
      history.replaceState(null, "", `?tab=${next}`);
    } catch {}
  };
  return (
    <div className="template-library">
      {storefrontsEnabled && (
        <div className="template-library-tabs" role="tablist" aria-label="Template type">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "themes"}
            aria-controls="library-themes"
            onClick={() => pickTab("themes")}
          >
            <Sparkles size={16} aria-hidden="true" />
            Complete themes
            <span>{COMPLETE_THEMES.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "storefronts"}
            aria-controls="library-storefronts"
            onClick={() => pickTab("storefronts")}
          >
            <LayoutTemplate size={16} aria-hidden="true" />
            Storefront designs
            <span>{SITE_TEMPLATES.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "products"}
            aria-controls="library-products"
            onClick={() => pickTab("products")}
          >
            <Store size={16} aria-hidden="true" />
            Single-product themes
            <span>{THEMES.length}</span>
          </button>
        </div>
      )}

      {tab === "themes" && storefrontsEnabled ? (
        <section id="library-themes" role="tabpanel" className="template-library-panel">
          <p className="template-library-intro">
            A finished shop to make your own: design, photos, collections, pages and sample products with several photos
            each. Swap in your photos, rename the products and you&apos;re ready to go.
          </p>
          <CompleteThemes
            inUse={Object.fromEntries(
              COMPLETE_THEMES.map((theme) => [theme.template, usedBy(theme.template).map((s) => s.name)]),
            )}
          />
        </section>
      ) : tab === "storefronts" && storefrontsEnabled ? (
        <section id="library-storefronts" role="tabpanel" className="template-library-panel">
          <p className="template-library-intro">
            Complete looks for a store with many products: colours, fonts, header, homepage blocks and starter pages.
            Pick one for a storefront you have, or start a new storefront with it.
          </p>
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
          <div className="template-library-grid">
            {designs.map((t) => {
              const users = usedBy(t.id);
              return (
                <article key={t.id} className="template-library-card">
                  <Miniature template={t} />
                  <div className="template-library-copy">
                    <span className="template-library-kinds">{kindLabels(t)}</span>
                    <h2>{t.name}</h2>
                    <p>{t.summary}</p>
                    {users.length > 0 && (
                      <small className="template-library-used">
                        <Check size={13} aria-hidden="true" />
                        In use on {users.map((u) => u.name).join(", ")}
                      </small>
                    )}
                    <Button className="button primary" onClick={() => setChosen(t)}>
                      <Paintbrush size={15} />
                      Use this design
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : (
        <section id="library-products" role="tabpanel" className="template-library-panel">
          <p className="template-library-intro">
            Looks for a page that sells one product. Start a new product with a theme here; for a product you already
            have, switch its theme in the product&apos;s Brand tab. Your content stays when you switch.
          </p>
          <div className="template-library-grid">
            {THEMES.map((id) => {
              const t = THEME_TOKENS[id];
              return (
                <article key={id} className="template-library-card">
                  <ThemeMiniature theme={id} />
                  <div className="template-library-copy">
                    <span className="template-library-kinds">{t.dark ? "Dark" : "Light"} theme</span>
                    <h2>{t.label}</h2>
                    <p>{t.description}</p>
                    <Button
                      nativeButton={false}
                      render={<Link href={`/admin/products/new-store?theme=${id}`} />}
                      className="button primary"
                    >
                      Start a product with {t.label}
                      <ArrowRight size={15} />
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <Dialog open={!!chosen} onOpenChange={(open) => !open && setChosen(null)}>
        <DialogContent className="template-place-dialog">
          {chosen && (
            <>
              <DialogTitle>Where should {chosen.name} go?</DialogTitle>
              <DialogDescription>
                The storefront studio opens with {chosen.name} ready. You confirm there, and nothing goes live until you
                publish.
              </DialogDescription>
              {storefronts.length > 0 && (
                <ul className="template-place-list">
                  {storefronts.map((s) => (
                    <li key={s.id}>
                      {s.template === chosen.id ? (
                        <span className="template-place-row is-current">
                          <strong>{s.name}</strong>
                          <small>Already uses {chosen.name}</small>
                        </span>
                      ) : (
                        <Link
                          className="template-place-row"
                          href={`/admin/site/${s.id}?template=${encodeURIComponent(chosen.id)}`}
                        >
                          <strong>{s.name}</strong>
                          <small>{s.live ? "Live" : "Draft"}</small>
                          <ArrowRight size={16} aria-hidden="true" />
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <div className="template-place-new">
                <CreateStorefrontButton
                  template={{ id: chosen.id, name: chosen.name }}
                  label={storefronts.length ? "Start a new storefront instead" : `Start a storefront with ${chosen.name}`}
                  variant={storefronts.length ? "secondary" : "primary"}
                />
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
