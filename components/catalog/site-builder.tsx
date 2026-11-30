"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronRight,
  FileText,
  FolderOpen,
  LayoutTemplate,
  Monitor,
  Package,
  Paintbrush,
  Plus,
  Rocket,
  Save,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SiteImagePicker } from "./site-image-picker";
import { StoreModeChoice } from "./store-mode-choice";
import { SiteFrame, SiteHome, SiteShop } from "./site-view";
import {
  generateSiteLook,
  updateSiteDraft,
  SITE_FONTS,
  SITE_LAYOUTS,
  siteSlug,
  type SiteLook,
  type StoreSite,
} from "@/lib/store-site";
import type { loadSiteEditor } from "@/lib/store-sites";
import { DeleteStoreButton } from "@/components/delete-store-button";
import { PreviewStorefrontButton } from "./storefront-actions";

const STEPS = [
  { id: "start", label: "Your direction", icon: Sparkles },
  { id: "products", label: "Products", icon: ShoppingBag },
  { id: "collections", label: "Collections", icon: FolderOpen },
  { id: "pages", label: "Pages & navigation", icon: FileText },
  { id: "look", label: "Your look", icon: Paintbrush },
  { id: "home", label: "Homepage", icon: LayoutTemplate },
  { id: "publish", label: "Ready to share", icon: Rocket },
];
const fonts: Record<string, string> = {
  inter: "Modern — Inter",
  space: "Geometric — Space Grotesk",
  fraunces: "Editorial — Fraunces",
  bricolage: "Expressive — Bricolage",
  manrope: "Refined — Manrope",
  jakarta: "Friendly — Jakarta",
};
const uid = () => crypto.randomUUID();
export function SiteBuilder({
  initial,
  storeId,
  liveUrl,
}: {
  initial: Awaited<ReturnType<typeof loadSiteEditor>>;
  storeId: string;
  liveUrl?: string;
}) {
  const router = useRouter();
  const [site, setSite] = useState(initial.site),
    [revision, setRevision] = useState(initial.revision),
    [step, setStep] = useState("start"),
    [phone, setPhone] = useState(false),
    [pending, setPending] = useState(false),
    [uploads, setUploads] = useState(0),
    [dirty, setDirty] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [published, setPublished] = useState(initial.published),
    [savedName, setSavedName] = useState(initial.site.name);
  const products = initial.products,
    base = initial.storefrontId
      ? `/sites/${initial.storefrontId}`
      : `/shops/${storeId}`;
  const members = products.filter((p) => site.productIds.includes(p.id));
  useEffect(() => {
    const protect = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [dirty]);
  function change(update: Partial<StoreSite>) {
    setSite((current) => updateSiteDraft(current, update));
    setDirty(true);
    setError("");
    setMessage("");
  }
  function look(update: Partial<SiteLook>) {
    change({ look: { ...site.look, ...update } });
  }
  const imageBusy = (busy: boolean) =>
    setUploads((n) => Math.max(0, n + (busy ? 1 : -1)));
  async function save(publish = false) {
    if (uploads) {
      setError("Wait for your images to finish uploading, then save.");
      return false;
    }
    setPending(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/site", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: publish ? "publish" : "save",
          revision,
          site,
          storefrontId: initial.storefrontId,
        }),
      });
      const result = await response.json();
      if (!response.ok)
        throw Error(result.error || "Your store could not be saved.");
      setRevision(result.revision);
      setSavedName(site.name);
      setDirty(false);
      if (publish) setPublished(true);
      setMessage(
        publish
          ? "Your store is live. Share its address when you’re ready."
          : "Draft saved. Your live store stays as it is.",
      );
      router.refresh();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Please try again.");
      return false;
    } finally {
      setPending(false);
    }
  }
  async function editProduct(href: string) {
    if (dirty && !(await save())) return;
    router.push(href);
  }
  const move = <T,>(items: T[], index: number, by: number) => {
    const next = [...items];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    return next;
  };
  const pick = (selected: string[], id: string) =>
    selected.includes(id)
      ? selected.filter((x) => x !== id)
      : [...selected, id];
  const productPicker = (
    selected: string[],
    onChange: (ids: string[]) => void,
    catalogOnly = true,
  ) => (
    <div className="builder-product-picker">
      {(catalogOnly ? members : products).map((p) => (
        <label key={p.id}>
          <Checkbox
            checked={selected.includes(p.id)}
            onCheckedChange={() => onChange(pick(selected, p.id))}
          />
          <span>
            {p.image ? (
              <Image src={p.image} alt="" width={64} height={76} unoptimized />
            ) : (
              <Package size={21} />
            )}
          </span>
          <span>
            <strong>{p.name}</strong>
            <small>
              {p.draft
                ? "Draft · publish before customers can buy"
                : "Published"}
            </small>
          </span>
        </label>
      ))}
      {!products.length && <p>Add a product first. You’ll select it here.</p>}
    </div>
  );
  return (
    <div className="site-builder">
      <header className="builder-top">
        <div>
          <span className="eyebrow">YOUR STOREFRONT STUDIO</span>
          <h1>Make it unmistakably yours.</h1>
          <p>A good first draft. Then every detail, your way.</p>
        </div>
        <div>
          <span className="builder-save-state">
            {dirty
              ? "Unsaved changes"
              : published
                ? "Live · draft editing"
                : "Draft"}
          </span>
          <Button
            variant="outline"
            className="button secondary"
            disabled={pending || uploads > 0}
            onClick={() => save()}
          >
            <Save size={15} />
            {pending ? "Saving…" : "Save draft"}
          </Button>
          {initial.storefrontId && (
            <PreviewStorefrontButton
              storefrontId={initial.storefrontId}
              disabled={dirty || pending || uploads > 0}
            />
          )}
          {published && (
            <Link
              href={liveUrl ?? base}
              target="_blank"
              rel="noopener noreferrer"
              className="button secondary"
            >
              Visit store
              <ArrowUpRight size={15} />
            </Link>
          )}
        </div>
      </header>
      <div className="builder-workspace">
        <aside className="builder-controls">
          <nav aria-label="Store builder">
            {STEPS.map(({ id, label, icon: Icon }, index) => (
              <Button
                key={id}
                variant="ghost"
                className={step === id ? "is-active" : ""}
                onClick={() => {
                  setStep(id);
                  setError("");
                }}
                aria-current={step === id ? "step" : undefined}
              >
                <Icon size={16} />
                <span>{label}</span>
                <small>{String(index + 1).padStart(2, "0")}</small>
              </Button>
            ))}
          </nav>
          <div className="builder-panel">
            {step === "start" && (
              <>
                <span className="builder-kicker">01 / The big picture</span>
                <h2>What are we building?</h2>
                <p>
                  Start focused or make room for a collection. You can change
                  direction later.
                </p>
                <StoreModeChoice
                  value={site.mode}
                  onChange={(mode) => change({ mode })}
                />
                <label>
                  Store name
                  <Input
                    value={site.name}
                    maxLength={80}
                    onChange={(e) => change({ name: e.target.value })}
                  />
                </label>
                <SiteImagePicker
                  label="Your logo"
                  onPendingChange={imageBusy}
                  value={site.logoPath}
                  onChange={(logoPath) => change({ logoPath })}
                />
                <label>
                  Describe your brand
                  <Textarea
                    value={site.description}
                    rows={3}
                    maxLength={500}
                    placeholder="What do you make, and who is it for?"
                    onChange={(e) => change({ description: e.target.value })}
                  />
                </label>
                <Button
                  className="button primary"
                  onClick={() => {
                    look(generateSiteLook(site.name + site.description));
                    setStep("look");
                  }}
                >
                  <Sparkles size={16} />
                  Create my starting direction
                </Button>
                <p className="builder-hint">
                  Your brief shapes a palette, typography and layout. Then
                  refine every detail yourself.
                </p>
              </>
            )}
            {step === "products" && (
              <>
                <span className="builder-kicker">
                  02 / Something worth sharing
                </span>
                <h2>Fill your shelves.</h2>
                <p>
                  Sell physical goods, digital downloads, or both. Each product
                  keeps its own photos, price and details.
                </p>
                <div className="builder-add-products">
                  <Button
                    variant="outline"
                    onClick={() =>
                      editProduct(
                        `/admin/products/new?storefront=${initial.storefrontId}`,
                      )
                    }
                  >
                    <FileText size={25} />
                    <strong>A digital product</strong>
                    <span>Guides, templates, files</span>
                    <Plus size={16} />
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() =>
                      editProduct(
                        `/admin/products/new-store?storefront=${initial.storefrontId}`,
                      )
                    }
                  >
                    <Package size={25} />
                    <strong>A physical product</strong>
                    <span>Goods, variants, shipping</span>
                    <Plus size={16} />
                  </Button>
                </div>
                <div className="builder-inventory">
                  {members.map((p) => (
                    <Button
                      variant="ghost"
                      key={p.id}
                      onClick={() => editProduct(`/admin/products/${p.id}`)}
                    >
                      <span className="builder-inventory-image">
                        {p.image ? (
                          <Image
                            src={p.image}
                            alt=""
                            width={64}
                            height={76}
                            unoptimized
                          />
                        ) : (
                          <Package size={24} />
                        )}
                      </span>
                      <span>
                        <strong>{p.name}</strong>
                        <small>
                          {p.draft ? "Draft" : "Published"} ·{" "}
                          {p.kind === "digital" ? "Download" : "Physical"}
                        </small>
                      </span>
                      <ChevronRight size={16} />
                    </Button>
                  ))}
                </div>
                <h3>Products sold in this storefront</h3>
                <p className="builder-hint">
                  Only these products appear in your shop and collections.
                  Selected standalone products become catalog items when you
                  save.
                </p>
                {productPicker(
                  site.productIds,
                  (productIds) =>
                    change({
                      productIds,
                      featuredIds: site.featuredIds.filter((id) =>
                        productIds.includes(id),
                      ),
                      heroProductId:
                        site.heroProductId &&
                        productIds.includes(site.heroProductId)
                          ? site.heroProductId
                          : null,
                      collections: site.collections.map((c) => ({
                        ...c,
                        productIds: c.productIds.filter((id) =>
                          productIds.includes(id),
                        ),
                      })),
                    }),
                  false,
                )}
                <h3>
                  {site.mode === "spotlight"
                    ? "Choose your hero product"
                    : "Feature on your homepage"}
                </h3>
                {site.mode === "spotlight" ? (
                  <Choice
                    label="Hero product"
                    value={site.heroProductId ?? ""}
                    items={members.map((p) => ({
                      value: p.id,
                      label: p.name,
                    }))}
                    onChange={(id) => change({ heroProductId: id || null })}
                  />
                ) : (
                  productPicker(site.featuredIds, (featuredIds) =>
                    change({ featuredIds }),
                  )
                )}
                <p className="builder-hint">
                  {site.mode === "catalog"
                    ? "Leave the selection empty to show your latest products automatically."
                    : "Your Spotlight homepage will focus on this product."}
                </p>
              </>
            )}
            {step === "collections" && (
              <>
                <span className="builder-kicker">03 / Make discovery easy</span>
                <h2>Give everything a place.</h2>
                <p>
                  Collections are your categories. A product can belong to more
                  than one.
                </p>
                {site.collections.map((c, index) => (
                  <div className="builder-edit-card" key={c.id}>
                    <div className="builder-edit-title">
                      <span>Collection {index + 1}</span>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${c.name}`}
                        onClick={() =>
                          change({
                            collections: site.collections.filter(
                              (x) => x.id !== c.id,
                            ),
                            navigation: site.navigation.filter(
                              (n) => n.target !== `collection:${c.id}`,
                            ),
                          })
                        }
                      >
                        <Trash2 size={15} />
                      </Button>
                    </div>
                    <label>
                      Name
                      <Input
                        value={c.name}
                        maxLength={60}
                        onChange={(e) =>
                          change({
                            collections: site.collections.map((x) =>
                              x.id === c.id
                                ? {
                                    ...x,
                                    name: e.target.value,
                                    slug: siteSlug(e.target.value),
                                  }
                                : x,
                            ),
                          })
                        }
                      />
                    </label>
                    <label>
                      Description
                      <Textarea
                        value={c.description}
                        maxLength={400}
                        rows={2}
                        onChange={(e) =>
                          change({
                            collections: site.collections.map((x) =>
                              x.id === c.id
                                ? { ...x, description: e.target.value }
                                : x,
                            ),
                          })
                        }
                      />
                    </label>
                    {productPicker(c.productIds, (ids) =>
                      change({
                        collections: site.collections.map((x) =>
                          x.id === c.id ? { ...x, productIds: ids } : x,
                        ),
                      }),
                    )}
                    <label className="builder-check">
                      <Checkbox
                        checked={site.navigation.some(
                          (n) => n.target === `collection:${c.id}`,
                        )}
                        onCheckedChange={(checked) =>
                          change({
                            navigation: checked
                              ? [
                                  ...site.navigation,
                                  {
                                    label: c.name,
                                    target: `collection:${c.id}`,
                                  },
                                ]
                              : site.navigation.filter(
                                  (n) => n.target !== `collection:${c.id}`,
                                ),
                          })
                        }
                      />
                      Show in the navigation
                    </label>
                  </div>
                ))}
                <Button
                  variant="outline"
                  className="builder-wide-button"
                  disabled={site.collections.length >= 30}
                  onClick={() => {
                    const id = uid();
                    change({
                      collections: [
                        ...site.collections,
                        {
                          id,
                          name: `Collection ${site.collections.length + 1}`,
                          slug: `collection-${site.collections.length + 1}`,
                          description: "",
                          productIds: [],
                        },
                      ],
                    });
                  }}
                >
                  <Plus size={16} />
                  Add a collection
                </Button>
              </>
            )}
            {step === "pages" && (
              <>
                <span className="builder-kicker">
                  04 / Tell the whole story
                </span>
                <h2>More than a product grid.</h2>
                <p>
                  Add an About page, FAQs or care instructions. Use the
                  navigation to guide your visitors.
                </p>
                {site.pages.map((p) => (
                  <div className="builder-edit-card" key={p.id}>
                    <div className="builder-edit-title">
                      <strong>{p.title}</strong>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${p.title}`}
                        onClick={() =>
                          change({
                            pages: site.pages.filter((x) => x.id !== p.id),
                            navigation: site.navigation.filter(
                              (n) => n.target !== `page:${p.id}`,
                            ),
                          })
                        }
                      >
                        <Trash2 size={15} />
                      </Button>
                    </div>
                    <label>
                      Page title
                      <Input
                        value={p.title}
                        maxLength={80}
                        onChange={(e) =>
                          change({
                            pages: site.pages.map((x) =>
                              x.id === p.id
                                ? {
                                    ...x,
                                    title: e.target.value,
                                    slug: siteSlug(e.target.value),
                                  }
                                : x,
                            ),
                          })
                        }
                      />
                    </label>
                    <label>
                      Page content
                      <Textarea
                        rows={6}
                        value={p.body}
                        maxLength={12000}
                        onChange={(e) =>
                          change({
                            pages: site.pages.map((x) =>
                              x.id === p.id
                                ? { ...x, body: e.target.value }
                                : x,
                            ),
                          })
                        }
                      />
                    </label>
                  </div>
                ))}
                <Button
                  variant="outline"
                  className="builder-wide-button"
                  disabled={site.pages.length >= 12}
                  onClick={() => {
                    const id = uid(),
                      title = site.pages.length
                        ? `Page ${site.pages.length + 1}`
                        : "About us";
                    change({
                      pages: [
                        ...site.pages,
                        { id, title, slug: siteSlug(title), body: "" },
                      ],
                      navigation:
                        site.navigation.length < 10
                          ? [
                              ...site.navigation,
                              { label: title, target: `page:${id}` },
                            ]
                          : site.navigation,
                    });
                  }}
                >
                  <Plus size={16} />
                  Add a page
                </Button>
                <h3>Your navigation</h3>
                {site.navigation.map((n, index) => (
                  <div className="builder-menu-row" key={index}>
                    <Input
                      aria-label={`Menu label ${index + 1}`}
                      maxLength={35}
                      value={n.label}
                      onChange={(e) =>
                        change({
                          navigation: site.navigation.map((x, i) =>
                            i === index ? { ...x, label: e.target.value } : x,
                          ),
                        })
                      }
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Move ${n.label} up`}
                      disabled={!index}
                      onClick={() =>
                        change({ navigation: move(site.navigation, index, -1) })
                      }
                    >
                      <ArrowUp size={14} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${n.label} from navigation`}
                      onClick={() =>
                        change({
                          navigation: site.navigation.filter(
                            (_, i) => i !== index,
                          ),
                        })
                      }
                    >
                      <XIcon />
                    </Button>
                  </div>
                ))}
                <Choice
                  label="Add a navigation link"
                  value=""
                  items={[
                    { value: "home", label: "Home" },
                    { value: "shop", label: "Shop" },
                    ...site.collections.map((c) => ({
                      value: `collection:${c.id}`,
                      label: c.name,
                    })),
                    ...site.pages.map((p) => ({
                      value: `page:${p.id}`,
                      label: p.title,
                    })),
                  ]}
                  onChange={(target) => {
                    const label =
                      target === "home"
                        ? "Home"
                        : target === "shop"
                          ? "Shop"
                          : (site.collections.find(
                              (c) => `collection:${c.id}` === target,
                            )?.name ??
                            site.pages.find((p) => `page:${p.id}` === target)
                              ?.title ??
                            "Page");
                    if (site.navigation.length < 10)
                      change({
                        navigation: [...site.navigation, { label, target }],
                      });
                  }}
                />
              </>
            )}
            {step === "look" && (
              <>
                <span className="builder-kicker">05 / Your signature</span>
                <h2>A look of your own.</h2>
                <p>
                  Every color, type pairing and shape is yours to set. The
                  preview responds as you go.
                </p>
                <Button
                  variant="outline"
                  className="builder-direction"
                  onClick={() =>
                    look(
                      generateSiteLook(
                        site.name + site.description,
                        crypto.getRandomValues(new Uint32Array(1))[0],
                      ),
                    )
                  }
                >
                  <Sparkles size={17} />
                  Show me another direction
                </Button>
                <h3>Layout</h3>
                <div className="builder-layouts">
                  {SITE_LAYOUTS.map((layout) => (
                    <Button
                      variant="outline"
                      key={layout}
                      className={
                        site.look.layout === layout ? "is-selected" : ""
                      }
                      aria-pressed={site.look.layout === layout}
                      onClick={() => look({ layout })}
                    >
                      <span data-mini-layout={layout}>
                        <i />
                        <b />
                        <em />
                      </span>
                      {layout.charAt(0).toUpperCase() + layout.slice(1)}
                    </Button>
                  ))}
                </div>
                <h3>Palette</h3>
                <div className="builder-colors">
                  {(
                    [
                      "background",
                      "surface",
                      "text",
                      "muted",
                      "accent",
                    ] as const
                  ).map((color) => (
                    <label key={color}>
                      <Input
                        type="color"
                        aria-label={`${color} color`}
                        value={site.look[color]}
                        onChange={(e) => look({ [color]: e.target.value })}
                      />
                      <span>
                        {
                          {
                            background: "Canvas",
                            surface: "Surfaces",
                            text: "Headlines",
                            muted: "Body copy",
                            accent: "Buttons & accents",
                          }[color]
                        }
                      </span>
                      <Input
                        aria-label={`${color} hex value`}
                        value={site.look[color]}
                        maxLength={7}
                        onChange={(e) => look({ [color]: e.target.value })}
                      />
                    </label>
                  ))}
                </div>
                <Choice
                  label="Heading style"
                  value={site.look.font}
                  items={SITE_FONTS.map((f) => ({ value: f, label: fonts[f] }))}
                  onChange={(font) => look({ font: font as SiteLook["font"] })}
                />
                <Choice
                  label="Body type"
                  value={site.look.bodyFont}
                  items={["inter", "manrope", "jakarta"].map((f) => ({
                    value: f,
                    label: fonts[f],
                  }))}
                  onChange={(bodyFont) =>
                    look({ bodyFont: bodyFont as SiteLook["bodyFont"] })
                  }
                />
                <label>
                  Corner softness <span>{site.look.radius}px</span>
                  <Input
                    type="range"
                    min={0}
                    max={40}
                    value={site.look.radius}
                    onChange={(e) => look({ radius: Number(e.target.value) })}
                  />
                </label>
                <Choice
                  label="Products per row"
                  value={String(site.look.columns)}
                  items={[2, 3, 4].map((n) => ({
                    value: String(n),
                    label: `${n} products`,
                  }))}
                  onChange={(n) => look({ columns: Number(n) as 2 | 3 | 4 })}
                />
                <Choice
                  label="Photo shape"
                  value={site.look.imageRatio}
                  items={[
                    { value: "square", label: "Square" },
                    { value: "portrait", label: "Portrait" },
                    { value: "landscape", label: "Landscape" },
                  ]}
                  onChange={(imageRatio) =>
                    look({ imageRatio: imageRatio as SiteLook["imageRatio"] })
                  }
                />
              </>
            )}
            {step === "home" && (
              <>
                <span className="builder-kicker">
                  06 / A welcome worth remembering
                </span>
                <h2>Compose your homepage.</h2>
                <p>
                  Switch sections on, set their words and move them into the
                  order that tells your story.
                </p>
                <label>
                  Announcement
                  <Input
                    maxLength={180}
                    value={site.announcement}
                    placeholder="A short message at the top of your store"
                    onChange={(e) => change({ announcement: e.target.value })}
                  />
                </label>
                <SiteImagePicker
                  label="Homepage photograph"
                  onPendingChange={imageBusy}
                  value={site.heroImagePath}
                  onChange={(heroImagePath) => change({ heroImagePath })}
                />
                <p className="builder-hint">
                  Or use one of your product photographs below.
                </p>
                <Choice
                  label="Hero photograph"
                  value={site.heroProductId ?? ""}
                  items={products.map((p) => ({ value: p.id, label: p.name }))}
                  onChange={(heroProductId) => change({ heroProductId })}
                />
                {site.sections.map((s, index) => (
                  <div className="builder-edit-card" key={s.id}>
                    <div className="builder-edit-title">
                      <label className="builder-check">
                        <Checkbox
                          checked={s.enabled}
                          onCheckedChange={(enabled) =>
                            change({
                              sections: site.sections.map((x) =>
                                x.id === s.id
                                  ? { ...x, enabled: enabled === true }
                                  : x,
                              ),
                            })
                          }
                        />
                        <strong>
                          {s.type.charAt(0).toUpperCase() + s.type.slice(1)}
                        </strong>
                      </label>
                      <span>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Move ${s.type} section up`}
                          disabled={!index}
                          onClick={() =>
                            change({ sections: move(site.sections, index, -1) })
                          }
                        >
                          <ArrowUp size={14} />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Move ${s.type} section down`}
                          disabled={index === site.sections.length - 1}
                          onClick={() =>
                            change({ sections: move(site.sections, index, 1) })
                          }
                        >
                          <ArrowDown size={14} />
                        </Button>
                      </span>
                    </div>
                    {s.enabled && (
                      <>
                        <label>
                          Heading
                          <Input
                            maxLength={160}
                            value={s.title}
                            onChange={(e) =>
                              change({
                                sections: site.sections.map((x) =>
                                  x.id === s.id
                                    ? { ...x, title: e.target.value }
                                    : x,
                                ),
                              })
                            }
                          />
                        </label>
                        <label>
                          Supporting words
                          <Textarea
                            maxLength={1800}
                            rows={3}
                            value={s.text}
                            onChange={(e) =>
                              change({
                                sections: site.sections.map((x) =>
                                  x.id === s.id
                                    ? { ...x, text: e.target.value }
                                    : x,
                                ),
                              })
                            }
                          />
                        </label>
                      </>
                    )}
                  </div>
                ))}
              </>
            )}
            {step === "publish" && (
              <>
                <span className="builder-kicker">07 / Ready for the world</span>
                <h2>Your store, ready to share.</h2>
                <p>
                  Save a private draft as often as you like. Publish when your
                  products, payment account and design are ready.
                </p>
                <div className="builder-publish-checks">
                  {[
                    [
                      true,
                      `${site.mode === "catalog" ? "Catalog" : "Spotlight"} store selected`,
                    ],
                    [
                      members.some((p) => !p.draft),
                      "At least one published product",
                    ],
                    [
                      site.mode !== "spotlight" || !!site.heroProductId,
                      "Hero product selected",
                    ],
                    [
                      site.sections.some(
                        (s) => s.type === "products" && s.enabled,
                      ),
                      "Products are visible on the homepage",
                    ],
                  ].map(([done, label]) => (
                    <p key={String(label)} className={done ? "is-done" : ""}>
                      <span>{done ? <Check size={14} /> : <span />}</span>
                      {label}
                    </p>
                  ))}
                </div>
                <p className="builder-hint">
                  Publishing also verifies your payment account and product
                  ownership on the server.
                </p>
                <Button
                  className="button primary builder-publish-button"
                  disabled={pending || uploads > 0}
                  onClick={() => save(true)}
                >
                  <Rocket size={17} />
                  {pending
                    ? "Checking & publishing…"
                    : published
                      ? "Publish updates"
                      : "Publish my store"}
                </Button>
                <Link href="/admin/settings" className="text-link">
                  Manage payments
                  <ArrowUpRight size={14} />
                </Link>
                {revision > 0 && !pending && (
                  <div className="builder-delete-area">
                    <p>
                      Remove this storefront and take its catalog offline. Past
                      orders are kept.
                    </p>
                    <DeleteStoreButton
                      name={savedName}
                      revision={revision}
                      storefront
                      storefrontId={initial.storefrontId ?? undefined}
                    />
                  </div>
                )}
                <div className="builder-address">
                  <small>Your storefront address</small>
                  <code>{liveUrl ?? base}</code>
                  <Link
                    href={`/admin/domains?product=storefront:${initial.storefrontId}`}
                    className="text-link"
                  >
                    Use your own domain
                    <ArrowUpRight size={14} />
                  </Link>
                </div>
              </>
            )}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            {message && (
              <p className="builder-success" role="status">
                <Check size={15} />
                {message}
              </p>
            )}
            {step !== "publish" && (
              <div className="builder-next">
                <Button
                  variant="ghost"
                  onClick={() => save()}
                  disabled={pending || uploads > 0}
                >
                  <Save size={14} />
                  Save progress
                </Button>
                <Button
                  className="button primary"
                  onClick={() =>
                    setStep(
                      STEPS[
                        Math.min(
                          STEPS.findIndex((s) => s.id === step) + 1,
                          STEPS.length - 1,
                        )
                      ].id,
                    )
                  }
                >
                  Continue
                  <ChevronRight size={15} />
                </Button>
              </div>
            )}
          </div>
        </aside>
        <section
          className="builder-preview"
          aria-label="Live storefront preview"
        >
          <div className="builder-preview-bar">
            <span>
              <i />
              Live preview<small>Your changes appear here</small>
            </span>
            <div>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Desktop preview"
                aria-pressed={!phone}
                onClick={() => setPhone(false)}
              >
                <Monitor size={17} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Phone preview"
                aria-pressed={phone}
                onClick={() => setPhone(true)}
              >
                <Smartphone size={17} />
              </Button>
            </div>
          </div>
          <div className={`builder-preview-stage ${phone ? "is-phone" : ""}`}>
            <div className="builder-preview-browser">
              <i />
              <i />
              <i />
              <span>{site.name}</span>
            </div>
            <SiteFrame site={site} base={base} preview>
              {step === "pages" && site.pages.length > 0 ? (
                <main className="catalog-page-copy">
                  <span className="catalog-eyebrow">{site.name}</span>
                  <h1>{site.pages.at(-1)!.title}</h1>
                  <p>{site.pages.at(-1)!.body}</p>
                </main>
              ) : step === "products" ||
                (step === "collections" && site.collections.length > 0) ? (
                <SiteShop
                  key={step}
                  site={site}
                  products={products}
                  collection={
                    step === "collections"
                      ? site.collections.at(-1)?.slug
                      : undefined
                  }
                  preview
                />
              ) : (
                <SiteHome site={site} products={products} base={base} preview />
              )}
            </SiteFrame>
          </div>
          <p className="builder-preview-caption">
            Your actual products. Your own look. Drafts stay private until you
            publish.
          </p>
        </section>
      </div>
      <div className="builder-mobile-shortcuts">
        <Button
          variant="outline"
          onClick={() =>
            document
              .querySelector(".builder-controls")
              ?.scrollIntoView({ behavior: "smooth" })
          }
        >
          <Paintbrush size={15} />
          Customize
        </Button>
        <Button
          className="button primary"
          onClick={() =>
            document
              .querySelector(".builder-preview")
              ?.scrollIntoView({ behavior: "smooth" })
          }
        >
          <Monitor size={15} />
          See preview
        </Button>
      </div>
    </div>
  );
}
function XIcon() {
  return <Trash2 size={14} />;
}
function Choice({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: string;
  items: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <label>
      {label}
      <Select
        items={items}
        value={value}
        onValueChange={(v) => onChange(v ?? "")}
      >
        <SelectTrigger aria-label={label}>
          <SelectValue placeholder="Choose an option" />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );
}
