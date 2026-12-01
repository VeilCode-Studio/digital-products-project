"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Radar } from "lucide-react";
import { slugify } from "@/lib/store-input";
import type { ThemeId } from "@/lib/store-themes";
import { TextField } from "./fields";
import { ThemePicker } from "./brand-tab";
import { Button } from "@/components/ui/button";
import { CustomLookControls } from "@/components/catalog/custom-look-controls";
import { generateSiteLook, type SiteLook } from "@/lib/store-site";

/** A physical research idea that doesn't have a store yet. */
export type StoreIdea = { id: string; title: string; stage: string };

/**
 * Name, URL and theme: enough to create a draft store, then the editor takes over. Starting from a
 * research idea uses its name and links the two, so the idea's card opens the store afterwards.
 */
export function NewStoreForm({
  ideas = [],
  storefrontId,
  storefrontsEnabled,
  initialTheme = "clean-minimal",
}: {
  ideas?: StoreIdea[];
  storefrontId?: string;
  storefrontsEnabled: boolean;
  /** A theme picked in the template library. */
  initialTheme?: ThemeId;
}) {
  const [ideaId, setIdeaId] = useState("");
  const router = useRouter();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [theme, setTheme] = useState<ThemeId>(initialTheme);
  const [look, setLook] = useState<SiteLook | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  return (
    <form
      className="se new-store"
      onSubmit={async (event) => {
        event.preventDefault();
        setPending(true);
        setError("");
        try {
          const response = ideaId
            ? await fetch("/api/admin/research", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  action: "create-store",
                  id: ideaId,
                  slug,
                  theme,
                  look,
                  storefrontId,
                }),
              })
            : await fetch("/api/admin/stores", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  action: "create",
                  name,
                  slug,
                  theme,
                  look,
                  storefrontId,
                }),
              });
          const result = await response.json().catch(() => ({}));
          if (!response.ok)
            throw new Error(
              result.error || "Couldn't create the store. Please try again.",
            );
          router.push(
            `/admin/products/${result.productId ?? result.id}#product`,
          );
        } catch (cause) {
          setError((cause as Error).message);
          setPending(false);
        }
      }}
    >
      <section className="workspace-panel form-panel">
        <div className="form-section-heading">
          <span className="step-number">01</span>
          <div>
            <h2>Name it</h2>
            <p>You can change both later.</p>
          </div>
        </div>
        {ideas.length > 0 && (
          <div className="se-field">
            <span className="se-label">
              <label className="se-label-text" htmlFor="new-store-idea">
                Start from a research idea
              </label>
              <span className="optional">Optional</span>
            </span>
            <div className="se-inline">
              <Radar size={16} aria-hidden />
              <select
                id="new-store-idea"
                value={ideaId}
                onChange={(event) => {
                  const idea = ideas.find(
                    (entry) => entry.id === event.target.value,
                  );
                  setIdeaId(idea?.id ?? "");
                  if (idea) {
                    setName(idea.title);
                    if (!slugTouched) setSlug(slugify(idea.title));
                  }
                }}
              >
                <option value="">No, start from scratch</option>
                {ideas.map((idea) => (
                  <option key={idea.id} value={idea.id}>
                    {idea.title} · {idea.stage}
                  </option>
                ))}
              </select>
            </div>
            <span className="field-help">
              The store takes the idea&apos;s name, the idea moves to Testing,
              and its card links to the store.
            </span>
          </div>
        )}
        <TextField
          label="Product name"
          required
          max={120}
          value={name}
          placeholder="Nebula Galaxy Projector"
          help={
            ideaId
              ? "Uses the idea's name. Rename the store in the editor, or rename the idea on the research board first."
              : undefined
          }
          onChange={(value) => {
            if (ideaId) return;
            setName(value);
            if (!slugTouched) setSlug(slugify(value));
          }}
        />
        <TextField
          label="Store URL"
          required
          max={80}
          prefix="/s/"
          value={slug}
          placeholder="nebula"
          help="Short and memorable works best in TikTok bios and captions."
          onChange={(value) => {
            setSlugTouched(true);
            setSlug(value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
          }}
        />
      </section>
      {!storefrontId && (
        <section className="workspace-panel form-panel">
          <div className="form-section-heading">
            <span className="step-number">02</span>
            <div>
              <h2>Make it your own</h2>
              <p>
                Start with a preset or design your own look before creating your
                product.
              </p>
            </div>
          </div>
          <div className="look-mode-buttons">
            <Button
              type="button"
              variant={!look ? "default" : "outline"}
              onClick={() => setLook(null)}
              disabled={pending}
            >
              Choose a starting style
            </Button>
            <Button
              type="button"
              variant={look ? "default" : "outline"}
              onClick={() => setLook(look ?? generateSiteLook(name, 0))}
              disabled={pending}
            >
              Design my own look
            </Button>
          </div>
          {look ? (
            <CustomLookControls
              value={look}
              onChange={setLook}
              brief={name}
              disabled={pending}
            />
          ) : (
            <ThemePicker value={theme} onChange={setTheme} />
          )}
          {storefrontsEnabled && (
            <Link className="storefront-create-link" href="/admin/site">
              <span>
                <strong>Create your storefront</strong>
                <small>
                  Bring your products together with your own homepage,
                  categories and navigation.
                </small>
              </span>
              <ArrowRight size={20} />
            </Link>
          )}
        </section>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button
        className="button primary"
        disabled={pending || !name.trim() || !slug}
      >
        {pending ? (
          "Creating your store…"
        ) : (
          <>
            {storefrontId ? "Add product" : "Create store"}{" "}
            <ArrowRight size={16} aria-hidden />
          </>
        )}
      </button>
      <p className="field-help">
        The store starts as a draft with a ready-made page layout. Only you can
        see it until you publish.
      </p>
    </form>
  );
}
