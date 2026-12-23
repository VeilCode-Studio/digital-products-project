"use client";
import { useEffect, useRef, useState } from "react";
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
  LayoutGrid,
  Lightbulb,
  Monitor,
  Package,
  Paintbrush,
  Plus,
  Rocket,
  Save,
  Search,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Trash2,
  ChevronDown,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { SiteImagePicker } from "./site-image-picker";
import { StoreModeChoice } from "./store-mode-choice";
import { SiteFrame, SiteHome, SiteShop } from "./site-view";
import { StoreCartProvider } from "./store-cart";
import { fromLocalInput, toLocalInput } from "@/lib/countdown-time";
import { TemplateGallery } from "./template-gallery";
import { applyTemplate, findTemplate, siteQuality } from "@/lib/site-templates";
import {
  generateSiteLook,
  updateSiteDraft,
  SITE_FONTS,
  SITE_BODY_FONTS,
  SITE_LAYOUTS,
  siteSlug,
  siteVariables,
  adaptSection,
  socialUrl,
  MAX_SECTIONS,
  SOCIAL_NETWORKS,
  type SocialNetwork,
  type SiteSection,
  type SiteLook,
  type StoreSite,
} from "@/lib/store-site";
import type { loadSiteEditor } from "@/lib/store-sites";
import { APPS, withApps, type AppKey } from "@/lib/apps";
import { InstallAppButton } from "@/components/apps-view";
import { DeleteStoreButton } from "@/components/delete-store-button";
import { Choice, LayoutPicker, Segmented } from "./builder-controls";
import { SaveBlockButton, SavedBlockLibrary, SavedBlocksProvider } from "./saved-blocks";
import { BlockOptions } from "./block-editor";
import { PreviewStorefrontButton } from "./storefront-actions";
import { SearchChecklist, SearchConsoleSetup, SearchSettings, ShoppingFeedSetup } from "@/components/seo/search-settings";
import { seoChecks, storefrontSeoPages, type SeoSettings } from "@/lib/seo-settings";

const STEPS = [
  { id: "design", label: "Choose a design", icon: LayoutGrid },
  { id: "basics", label: "Name & logo", icon: Sparkles },
  { id: "products", label: "Products", icon: ShoppingBag },
  { id: "collections", label: "Collections", icon: FolderOpen },
  { id: "pages", label: "Pages & navigation", icon: FileText },
  { id: "look", label: "Fine-tune the look", icon: Paintbrush },
  { id: "home", label: "Homepage", icon: LayoutTemplate },
  { id: "search", label: "Search & sharing", icon: Search },
  { id: "publish", label: "Ready to share", icon: Rocket },
];
const fonts: Record<string, string> = {
  inter: "Modern — Inter",
  space: "Geometric — Space Grotesk",
  fraunces: "Editorial — Fraunces",
  bricolage: "Expressive — Bricolage",
  manrope: "Refined — Manrope",
  jakarta: "Friendly — Jakarta",
  playfair: "Classic serif — Playfair",
  cormorant: "Luxury serif — Cormorant",
  dmserif: "Bold serif — DM Serif",
  syne: "Statement — Syne",
  outfit: "Clean round — Outfit",
  dmsans: "Neutral — DM Sans",
  lora: "Bookish serif — Lora",
};
const uid = () => crypto.randomUUID();
/** Plain-language names and help for each homepage block. */
const BLOCKS: Record<
  SiteSection["type"],
  { name: string; help: string; title: string; text: string; rows?: number; removable?: boolean; example?: [string, string] }
> = {
  hero: { name: "Welcome banner", help: "The first thing visitors see: a short headline, one line about you and your best photo.", title: "Headline", text: "Short line under the headline" },
  collections: { name: "Collections", help: "Picture tiles that open each collection. Shows once you have collections.", title: "Heading", text: "Supporting words (optional)" },
  products: { name: "Products", help: "Your featured products. If you haven't chosen any, your newest products appear.", title: "Heading", text: "Supporting words (optional)" },
  story: { name: "Your story", help: "A few warm lines about who you are. Hidden until you write something.", title: "Heading", text: "Your story", rows: 4, removable: true, example: ["Our story", ""] },
  values: { name: "Promises", help: "Short reasons to buy from you, like “Free shipping” or “Handmade”. One per line, up to six.", title: "Heading (optional)", text: "Promises, one per line", rows: 4, removable: true, example: ["Why shop with us", "Free shipping\nEasy returns\nSecure checkout"] },
  banner: { name: "Colour banner", help: "A bold block in your accent colour with a Shop now button. Great for offers and launches.", title: "Headline", text: "Supporting words", removable: true, example: ["New arrivals are here", "Be the first to try our latest products."] },
  newsletter: { name: "Newsletter sign-up", help: "Lets visitors join your email list. They get an email to confirm first, and new subscribers show up under Subscribers.", title: "Heading", text: "Why join (optional)", removable: true, example: ["Join our newsletter", "Be the first to hear about new products and offers."] },
  quote: { name: "Customer quote", help: "Real words from a real customer build trust. Only use quotes you have been given.", title: "The quote", text: "Who said it", rows: 3, removable: true, example: ["", "A happy customer"] },
  feature: { name: "Photo with text", help: "A big photo beside a heading, a few lines and a button. Great for a hero product, a material or a promise.", title: "Heading", text: "Words beside the photo", rows: 4, removable: true, example: ["Made to last", "Tell shoppers what makes this special, in two or three sentences."] },
  gallery: { name: "Photo gallery", help: "A grid or mosaic of photos, each with an optional caption and link. Use it as a lookbook or to show products in real life.", title: "Heading (optional)", text: "Supporting words (optional)", removable: true, example: ["Get the look", ""] },
  spotlight: { name: "Product spotlight", help: "One product, big: its photos, price and an Add to bag button right on your homepage.", title: "Heading (optional)", text: "Why it's special (optional)", rows: 3, removable: true, example: ["Our best seller", ""] },
  testimonials: { name: "Customer quotes", help: "Several real quotes side by side, with names and optional photos. Hidden until you add one.", title: "Heading", text: "Supporting words (optional)", removable: true, example: ["What customers say", ""] },
  faq: { name: "Questions and answers", help: "Answer the questions people ask before buying: delivery, sizing, care. Answers open when tapped.", title: "Heading", text: "Supporting words (optional)", removable: true, example: ["Questions, answered", ""] },
  stats: { name: "Numbers", help: "Three or four short facts in big type, like “12 years” or “Made in Lisbon”. Only use true ones.", title: "Heading (optional)", text: "Supporting words (optional)", removable: true, example: ["", ""] },
};
/** Gift card amounts an owner can offer, in the smallest currency unit. */
const GIFT_AMOUNTS = [1000, 2500, 5000, 10000, 20000];
const GENERIC_COLLECTIONS = ["New arrivals", "Best sellers", "Gifts", "Sale"];
export function SiteBuilder({
  initial,
  storeId,
  liveUrl,
  feedUrl,
  pickedTemplate,
}: {
  initial: Awaited<ReturnType<typeof loadSiteEditor>>;
  storeId: string;
  liveUrl?: string;
  /** The storefront's Google Shopping product feed (lib/google-feed.ts). */
  feedUrl?: string;
  /** A design chosen in the template library; the studio opens on it, ready to confirm. */
  pickedTemplate?: string;
}) {
  const router = useRouter();
  const picked = findTemplate(pickedTemplate) ?? null;
  const [site, setSite] = useState(initial.site),
    [revision, setRevision] = useState(initial.revision),
    [step, setStep] = useState(picked || !initial.site.template ? "design" : "basics"),
    [focusSection, setFocusSection] = useState(""),
    // The homepage block whose settings are open; the rest show as one row each.
    [openBlock, setOpenBlock] = useState<string | null>(null),
    [phone, setPhone] = useState(false),
    [pending, setPending] = useState(false),
    [uploads, setUploads] = useState(0),
    [dirty, setDirty] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    // Products that couldn't go on sale when publishing, each with a link to where it's fixed.
    [fixes, setFixes] = useState<{ id: string; name: string; reason: string; href: string }[]>([]),
    [published, setPublished] = useState(initial.published),
    [savedName, setSavedName] = useState(initial.site.name);
  const products = initial.products,
    base = initial.storefrontId
      ? `/sites/${initial.storefrontId}`
      : `/shops/${storeId}`;
  const members = products.filter((p) => site.productIds.includes(p.id));
  const apps = initial.apps,
    hasApp = (key: AppKey) => apps.includes(key),
    // The preview shows what shoppers will see: settings of apps that aren't installed are left out.
    shown = withApps(site, apps);
  const template = findTemplate(site.template);
  const checks = siteQuality(site, products);
  const doneChecks = checks.filter((c) => c.done).length;
  const nextCheck = checks.find((c) => !c.done);
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusSection) return;
    const card = document.getElementById(`builder-section-${focusSection}`);
    card?.scrollIntoView({ behavior: "smooth", block: "center" });
    card?.classList.add("is-flash");
    const t = setTimeout(() => {
      card?.classList.remove("is-flash");
      setFocusSection("");
    }, 1600);
    return () => clearTimeout(t);
  }, [focusSection, step]);
  function go(next: string) {
    setStep(next);
    setError("");
    if (window.matchMedia("(max-width: 1000px)").matches)
      panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  /** Clicking the preview opens the matching editor, so people can edit what they see. */
  function editFromPreview(event: React.MouseEvent) {
    const clicked = event.target as HTMLElement;
    // The bag, hearts and add-to-bag buttons work in the preview, so you can try your store as a
    // shopper. Links inside them still stay put: draft pages aren't public yet.
    if (clicked.closest("[data-live]")) {
      if (clicked.closest("a")) event.preventDefault();
      return;
    }
    const target = clicked.closest<HTMLElement>("[data-edit]");
    event.preventDefault();
    if (!target?.dataset.edit) return;
    event.stopPropagation();
    const where = target.dataset.edit;
    if (where.startsWith("section:")) {
      setStep("home");
      setFocusSection(where.slice(8));
      setOpenBlock(where.slice(8));
    } else go(where);
  }
  const tip = (text?: string) =>
    text && (
      <p className="builder-tip">
        <Lightbulb size={16} aria-hidden="true" />
        <span>
          <strong>{template?.name} tip</strong> {text}
        </span>
      </p>
    );
  const section = (id: string, update: Partial<SiteSection>) =>
    change({ sections: site.sections.map((x) => (x.id === id ? { ...x, ...update } : x)) });
  // The newest edits, so ones made while a save is on its way still count as unsaved.
  const latestSite = useRef(site);
  useEffect(() => {
    latestSite.current = site;
  }, [site]);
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
  // Search & sharing: the pages that take their own settings, and what Google would mind.
  const [openSearch, setOpenSearch] = useState<string | null>("home");
  const searchPages = storefrontSeoPages(site);
  const searchIssues = seoChecks(
    searchPages.map((page) => ({
      label: page.label,
      where: page.where,
      title: page.seo?.title || page.auto.title,
      description: page.seo?.description || page.auto.description,
      hidden: page.seo?.hidden,
    })),
  );
  function setSeo(where: string, seo: SeoSettings | undefined) {
    const clean = seo && Object.values(seo).some(Boolean) ? seo : undefined;
    if (where === "home") change({ seo: clean });
    else if (where.startsWith("collection:"))
      change({ collections: site.collections.map((c) => (c.id === where.slice(11) ? { ...c, seo: clean } : c)) });
    else change({ pages: site.pages.map((p) => (p.id === where.slice(5) ? { ...p, seo: clean } : p)) });
  }
  function openSearchPage(where: string) {
    setOpenSearch(where);
    setTimeout(() => document.getElementById(`seo-${where}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 30);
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
    setFixes([]);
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
      }).catch(() => {
        throw Error("We couldn’t reach PodStore. Check your connection and try again.");
      });
      const result = await response.json().catch(() => ({}));
      if (Array.isArray(result.held)) setFixes(result.held);
      if (!response.ok || result.revision == null)
        throw Error(result.error || "Your store could not be saved. Please try again.");
      setRevision(result.revision);
      setSavedName(site.name);
      const newer = latestSite.current !== site;
      setDirty(newer);
      if (publish) setPublished(true);
      const held: unknown[] = result.held ?? [];
      if (!publish)
        toast.success("Draft saved", {
          id: "storefront-draft",
          description: newer
            ? "The changes you made while it was saving aren’t in it yet. Save again to keep them."
            : published
              ? "Your live store stays as it is until you publish."
              : "Only you can see it until you publish.",
        });
      else
        setMessage(
          held.length
            ? `Your store is live. ${held.length === 1 ? "One product isn’t" : `${held.length} products aren’t`} ready to sell yet and ${held.length === 1 ? "stays" : "stay"} hidden until it’s fixed and you publish again:`
            : "Your store is live, with every product in its catalog on sale. Share its address when you’re ready.",
        );
      router.refresh();
      return true;
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "Please try again.";
      setError(reason);
      if (!publish)
        toast.error("Draft not saved", { id: "storefront-draft", description: reason, duration: 10000 });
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
              className="button secondary"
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
                onClick={() => go(id)}
                aria-current={step === id ? "step" : undefined}
              >
                <Icon size={16} />
                <span>{label}</span>
                <small>{String(index + 1).padStart(2, "0")}</small>
              </Button>
            ))}
          </nav>
          <div className="builder-panel" ref={panelRef}>
            <details className="builder-guide">
              <summary>
                <span
                  className="builder-guide-ring"
                  style={{ "--done": `${Math.round((doneChecks / checks.length) * 100)}%` } as React.CSSProperties}
                  aria-hidden="true"
                />
                <span>
                  <strong>
                    {doneChecks === checks.length ? "Your store looks ready" : "Your store checklist"}
                  </strong>
                  <small>
                    {doneChecks} of {checks.length} done
                    {nextCheck ? ` · Next: ${nextCheck.label}` : ""}
                  </small>
                </span>
              </summary>
              <ol>
                {checks.map((c) => (
                  <li key={c.id} className={c.done ? "is-done" : ""}>
                    <button type="button" onClick={() => go(c.step)}>
                      <span className="builder-guide-tick">{c.done && <Check size={12} />}</span>
                      <span>
                        <strong>{c.label}</strong>
                        {!c.done && <small>{c.hint}</small>}
                      </span>
                      {!c.done && <ChevronRight size={15} />}
                    </button>
                  </li>
                ))}
              </ol>
            </details>
            {step === "design" && (
              <>
                <span className="builder-kicker">01 / Start with a design</span>
                <h2>Pick a look you love.</h2>
                <p>
                  Each design is made for a kind of shop and ready to use. Pick
                  one, then make it yours. You can switch at any time.
                </p>
                <TemplateGallery
                  initialChoice={picked}
                  current={site.template}
                  hasProducts={members.length > 0 || site.collections.length > 0}
                  onApply={(t) => {
                    change(applyTemplate(site, t));
                    setMessage(`${t.name} is on. Check the preview, then continue to add your name and logo.`);
                  }}
                />
              </>
            )}
            {step === "basics" && (
              <>
                <span className="builder-kicker">02 / The basics</span>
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
                <SiteImagePicker
                  label="Browser tab icon"
                  onPendingChange={imageBusy}
                  value={site.faviconPath ?? null}
                  onChange={(faviconPath) => change({ faviconPath })}
                />
                <p className="builder-hint">
                  The small icon in browser tabs and bookmarks. Use a square
                  image, at least 180 × 180 px. Without one, your logo is
                  used; without a logo, the first letter of your store name
                  on your accent colour.
                </p>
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
                <p className="builder-hint">
                  Your description appears under your homepage headline and in
                  your footer. One or two sentences is perfect.
                </p>
                <label>
                  Footer message <span className="optional">optional</span>
                  <Input
                    value={site.footerNote ?? ""}
                    maxLength={200}
                    placeholder="Like “Handmade in Lisbon. Free delivery over $80.”"
                    onChange={(e) => change({ footerNote: e.target.value || undefined })}
                  />
                </label>
                <div className="builder-social">
                  <h3>Social profiles</h3>
                  <p className="builder-hint">They appear in your footer and menu, in this order.</p>
                  {(site.social ?? []).map((link, index) => {
                    const label = SOCIAL_NETWORKS[link.network].label;
                    const bad = !!link.url.trim() && !socialUrl(link.network, link.url);
                    return (
                      <div className="builder-social-row" key={link.network}>
                        <label>
                          {label}
                          <Input
                            value={link.url}
                            maxLength={300}
                            placeholder={`${SOCIAL_NETWORKS[link.network].hosts[0]}/yourshop`}
                            aria-invalid={bad || undefined}
                            onChange={(e) =>
                              change({ social: (site.social ?? []).map((x, i) => (i === index ? { ...x, url: e.target.value } : x)) })
                            }
                          />
                        </label>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Remove ${label}`}
                          onClick={() => change({ social: (site.social ?? []).filter((_, i) => i !== index) })}
                        >
                          <Trash2 size={14} />
                        </Button>
                        {bad && <p className="builder-warn">Paste your {label} profile address, like {SOCIAL_NETWORKS[link.network].hosts[0]}/yourshop.</p>}
                      </div>
                    );
                  })}
                  {(site.social ?? []).length < Object.keys(SOCIAL_NETWORKS).length && (
                    <Choice
                      label="Add a profile"
                      value=""
                      items={(Object.keys(SOCIAL_NETWORKS) as SocialNetwork[])
                        .filter((network) => !(site.social ?? []).some((x) => x.network === network))
                        .map((network) => ({ value: network, label: SOCIAL_NETWORKS[network].label }))}
                      onChange={(network) =>
                        network && change({ social: [...(site.social ?? []), { network: network as SocialNetwork, url: "" }] })
                      }
                    />
                  )}
                </div>
              </>
            )}
            {step === "products" && (
              <>
                <span className="builder-kicker">
                  03 / Something worth sharing
                </span>
                <h2>Fill your shelves.</h2>
                <p>
                  Sell physical goods, digital downloads, or both. Each product
                  keeps its own photos, price and details.
                </p>
                {tip(template?.tips.photos)}
                {tip(template?.tips.products)}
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
                    : "Your single-product page will focus on this product."}
                </p>
                <h3>Offer one more thing in the bag</h3>
                {hasApp("order_bump") ? (
                  <>
                <Choice
                  label="Bag offer"
                  value={site.bagOffer?.productId ?? ""}
                  items={[
                    { value: "", label: "No offer" },
                    ...members
                      .filter((p) => p.price != null)
                      .map((p) => ({ value: p.id, label: p.name })),
                  ]}
                  onChange={(id) =>
                    change({
                      bagOffer: id
                        ? { productId: id, headline: site.bagOffer?.headline ?? "" }
                        : null,
                    })
                  }
                />
                {site.bagOffer && (
                  <label>
                    Why it goes well <span className="optional">optional</span>
                    <Input
                      value={site.bagOffer.headline}
                      maxLength={80}
                      placeholder="Pairs perfectly with everything in your bag"
                      onChange={(e) =>
                        change({
                          bagOffer: { ...site.bagOffer!, headline: e.target.value },
                        })
                      }
                    />
                  </label>
                )}
                <p className="builder-hint">
                  Shoppers see it at the bottom of their bag with a one-tap
                  Add button. A small, low-priced add-on works best.
                </p>
                  </>
                ) : (
                  <AppOffer app="order_bump" />
                )}
                <h3>Free shipping over an amount</h3>
                {hasApp("free_shipping") ? (
                  <>
                    <label>
                      Free US shipping when the bag reaches <span className="optional">leave empty for none</span>
                      <span className="input-prefix">
                        <span aria-hidden>$</span>
                        <Input
                          type="number"
                          inputMode="decimal"
                          min={1}
                          max={10000}
                          step="1"
                          placeholder="50"
                          defaultValue={site.freeShipping ? site.freeShipping.threshold / 100 : ""}
                          onChange={(e) => {
                            const dollars = Number(e.target.value);
                            change({
                              freeShipping:
                                e.target.value.trim() && Number.isFinite(dollars) && dollars >= 1 && dollars <= 10000
                                  ? { threshold: Math.round(dollars * 100) }
                                  : null,
                            });
                          }}
                        />
                      </span>
                    </label>
                    <p className="builder-hint">
                      The bag shows how much more gets free shipping, product pages say it next to the price, and
                      checkout drops the delivery charge once the goods reach it (before discount codes). Set it a
                      little above your typical order.
                    </p>
                  </>
                ) : (
                  <AppOffer app="free_shipping" />
                )}
                <h3>Sell gift cards</h3>
                {hasApp("gift_cards") ? (
                  <>
                <label className="builder-check builder-gift-toggle">
                  <Checkbox
                    checked={!!site.giftCards?.enabled}
                    onCheckedChange={(enabled) =>
                      change({
                        giftCards: {
                          enabled,
                          amounts: site.giftCards?.amounts?.length ? site.giftCards.amounts : [2500, 5000, 10000],
                          currency: site.giftCards?.currency ?? (members[0]?.currency === "gbp" ? "gbp" : "usd"),
                        },
                      })
                    }
                  />
                  <span>Add a Gift cards page to this storefront</span>
                </label>
                {site.giftCards?.enabled && (
                  <>
                    <div className="builder-gift-amounts" role="group" aria-label="Gift card amounts">
                      {GIFT_AMOUNTS.map((amount) => {
                        const on = site.giftCards!.amounts.includes(amount);
                        return (
                          <Button
                            key={amount}
                            type="button"
                            variant="outline"
                            aria-pressed={on}
                            className={on ? "is-selected" : ""}
                            onClick={() => {
                              const amounts = on
                                ? site.giftCards!.amounts.filter((a) => a !== amount)
                                : [...site.giftCards!.amounts, amount].sort((a, b) => a - b);
                              change({ giftCards: { ...site.giftCards!, amounts, enabled: amounts.length > 0 } });
                            }}
                          >
                            {new Intl.NumberFormat("en", { style: "currency", currency: site.giftCards!.currency, maximumFractionDigits: 0 }).format(amount / 100)}
                          </Button>
                        );
                      })}
                    </div>
                    <Choice
                      label="Currency"
                      value={site.giftCards.currency}
                      items={[
                        { value: "usd", label: "US dollars" },
                        { value: "gbp", label: "British pounds" },
                      ]}
                      onChange={(currency) => change({ giftCards: { ...site.giftCards!, currency: currency === "gbp" ? "gbp" : "usd" } })}
                    />
                  </>
                )}
                <p className="builder-hint">
                  Shoppers buy a card on your Gift cards page and the code is
                  emailed to the person they choose. Issue cards yourself on the
                  Gift cards page in your dashboard.
                </p>
                  </>
                ) : (
                  <AppOffer app="gift_cards" />
                )}
              </>
            )}
            {step === "collections" && (
              <>
                <span className="builder-kicker">04 / Make discovery easy</span>
                <h2>Give everything a place.</h2>
                <p>
                  Collections are your categories. A product can belong to more
                  than one.
                </p>
                {(() => {
                  const ideas = (template?.collections ?? GENERIC_COLLECTIONS).filter(
                    (name) => !site.collections.some((c) => c.slug === siteSlug(name)),
                  );
                  return (
                    ideas.length > 0 &&
                    site.collections.length < 30 && (
                      <div className="builder-ideas">
                        <small>
                          {template ? `Popular with ${template.name} shops.` : "Popular with most shops."} Tap to add:
                        </small>
                        <div>
                          {ideas.map((name) => (
                            <Button
                              key={name}
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                change({
                                  collections: [
                                    ...site.collections,
                                    { id: uid(), name, slug: siteSlug(name), description: "", productIds: [] },
                                  ],
                                })
                              }
                            >
                              <Plus size={13} />
                              {name}
                            </Button>
                          ))}
                        </div>
                      </div>
                    )
                  );
                })()}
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
                    <SiteImagePicker
                      label="Tile photo (optional)"
                      onPendingChange={imageBusy}
                      value={c.imagePath ?? null}
                      onChange={(imagePath) =>
                        change({
                          collections: site.collections.map((x) =>
                            x.id === c.id ? { ...x, imagePath } : x,
                          ),
                        })
                      }
                    />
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
                  05 / Tell the whole story
                </span>
                <h2>More than a product grid.</h2>
                <p>
                  Add an About page, FAQs or care instructions. Use the
                  navigation to guide your visitors.
                </p>
                <p className="builder-hint">
                  Leave a blank line between paragraphs. Start a line with{" "}
                  <code>## </code> for a heading or <code>- </code> for a bullet
                  point. Replace any starter text with your own words.
                </p>
                {tip(template?.tips.words)}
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
                    ...(shown.giftCards?.enabled ? [{ value: "gift-card", label: "Gift cards" }] : []),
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
                          : target === "gift-card"
                            ? "Gift cards"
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
                <span className="builder-kicker">06 / Your signature</span>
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
                <Segmented
                  label="Menu style"
                  value={site.look.header ?? "bar"}
                  items={[
                    ["bar", "Full-width bar"],
                    ["floating", "Floating pill"],
                  ]}
                  onChange={(header) => look({ header: header as SiteLook["header"] })}
                />
                <LayoutPicker
                  label="Header layout"
                  kind="header"
                  value={site.look.headerLayout ?? "classic"}
                  items={[
                    ["classic", "Menu in the middle"],
                    ["left", "Name and menu left"],
                    ["centered", "Name centred, menu below"],
                    ["minimal", "Menu behind a button"],
                  ]}
                  onChange={(headerLayout) =>
                    look({ headerLayout: headerLayout === "classic" ? undefined : (headerLayout as SiteLook["headerLayout"]) })
                  }
                />
                <label className="builder-check">
                  <Checkbox
                    checked={site.look.stickyHeader !== false}
                    onCheckedChange={(on) => look({ stickyHeader: on === true ? undefined : false })}
                  />
                  Keep the header on screen while shoppers scroll
                </label>
                <p className="builder-hint">
                  On phones and tablets every layout becomes the compact header: a menu button, your name and the bag.
                </p>
                <Segmented
                  label="Homepage photo"
                  value={site.look.hero ?? "split"}
                  items={[
                    ["split", "Beside the words"],
                    ["framed", "Framed"],
                    ["full", "Edge to edge"],
                  ]}
                  onChange={(hero) => look({ hero: hero as SiteLook["hero"] })}
                />
                <Segmented
                  label="Heading letters"
                  value={site.look.headingCase ?? "normal"}
                  items={[
                    ["normal", "As typed"],
                    ["lower", "lowercase"],
                    ["upper", "UPPERCASE"],
                  ]}
                  onChange={(headingCase) => look({ headingCase: headingCase as SiteLook["headingCase"] })}
                />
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
                <label className="builder-check">
                  <Checkbox
                    checked={!!site.look.footer}
                    onCheckedChange={(on) => look({ footer: on ? site.look.text : null })}
                  />
                  Give the footer its own colour
                </label>
                {site.look.footer && (
                  <div className="builder-colors">
                    <label>
                      <Input
                        type="color"
                        aria-label="Footer color"
                        value={site.look.footer}
                        onChange={(e) => look({ footer: e.target.value })}
                      />
                      <span>Footer</span>
                      <Input
                        aria-label="Footer hex value"
                        value={site.look.footer}
                        maxLength={7}
                        onChange={(e) => look({ footer: e.target.value })}
                      />
                    </label>
                  </div>
                )}
                <p className="builder-hint">
                  Text on your buttons and footer switches between black and
                  white by itself, so it always stays readable.
                </p>
                <LayoutPicker
                  label="Footer layout"
                  kind="footer"
                  value={site.look.footerLayout ?? "columns"}
                  items={[
                    ["columns", "Columns of links"],
                    ["centered", "Centred"],
                    ["minimal", "One slim row"],
                    ["statement", "Your name, huge"],
                  ]}
                  onChange={(footerLayout) =>
                    look({ footerLayout: footerLayout === "columns" ? undefined : (footerLayout as SiteLook["footerLayout"]) })
                  }
                />
                {site.mode === "catalog" && (
                  <>
                    <Segmented
                      label="Collection buttons"
                      value={site.look.pills ?? "wrap"}
                      items={[
                        ["wrap", "Wrap everywhere"],
                        ["wrap-phone", "Wrap on phones"],
                        ["scroll", "One line, swipe"],
                      ]}
                      onChange={(pills) =>
                        look({ pills: pills === "wrap" ? undefined : (pills as SiteLook["pills"]) })
                      }
                    />
                    <p className="builder-hint">
                      The All, Tops, Bottoms… buttons on your shop and collection pages. Wrapping shows every
                      collection at once; one line keeps them short but hides some off the edge.
                    </p>
                  </>
                )}
                <Choice
                  label="Heading style"
                  value={site.look.font}
                  items={SITE_FONTS.map((f) => ({ value: f, label: fonts[f] }))}
                  onChange={(font) => look({ font: font as SiteLook["font"] })}
                />
                <Choice
                  label="Body type"
                  value={site.look.bodyFont}
                  items={SITE_BODY_FONTS.map((f) => ({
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
              <SavedBlocksProvider>
                <span className="builder-kicker">
                  07 / A welcome worth remembering
                </span>
                <h2>Compose your homepage.</h2>
                <p>
                  Your homepage is a stack of blocks. Switch them on or off,
                  write their words and move them into order. Click any part of
                  the preview to jump straight to it.
                </p>
                {tip(template?.tips.words)}
                <label>
                  Announcement
                  <Input
                    maxLength={180}
                    value={site.announcement}
                    placeholder="A short message at the top of your store"
                    onChange={(e) => change({ announcement: e.target.value })}
                  />
                </label>
                {hasApp("countdown") ? (
                  <>
                <label>
                  Sale countdown <span className="optional">optional</span>
                  <Input
                    type="datetime-local"
                    value={toLocalInput(site.countdown?.endsAt)}
                    onChange={(e) => {
                      const endsAt = fromLocalInput(e.target.value);
                      change({ countdown: endsAt ? { label: site.countdown?.label ?? "Sale ends in", endsAt } : null });
                    }}
                  />
                </label>
                {site.countdown && (
                  <label>
                    Countdown message
                    <Input
                      maxLength={80}
                      value={site.countdown.label}
                      placeholder="Sale ends in"
                      onChange={(e) => change({ countdown: { ...site.countdown!, label: e.target.value } })}
                    />
                  </label>
                )}
                <p className="builder-hint">
                  A bar above your header counts down to the time you pick, in your
                  own time zone, then disappears by itself.
                </p>
                  </>
                ) : (
                  <AppOffer app="countdown" />
                )}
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
                  <div className={`builder-edit-card${openBlock === s.id ? " is-open" : ""}`} key={s.id} id={`builder-section-${s.id}`}>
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
                        <strong>{BLOCKS[s.type].name}</strong>
                      </label>
                      <button
                        type="button"
                        className="builder-block-toggle"
                        aria-expanded={openBlock === s.id}
                        onClick={() => setOpenBlock(openBlock === s.id ? null : s.id)}
                      >
                        <span>{openBlock === s.id ? "Close" : s.title || s.text.split(/\n/)[0] || "Edit"}</span>
                        <ChevronDown size={15} aria-hidden="true" />
                      </button>
                      <span>
                        {BLOCKS[s.type].removable && (
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Remove the ${BLOCKS[s.type].name} block`}
                            onClick={() => change({ sections: site.sections.filter((x) => x.id !== s.id) })}
                          >
                            <Trash2 size={14} />
                          </Button>
                        )}
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Move ${BLOCKS[s.type].name} up`}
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
                          aria-label={`Move ${BLOCKS[s.type].name} down`}
                          disabled={index === site.sections.length - 1}
                          onClick={() =>
                            change({ sections: move(site.sections, index, 1) })
                          }
                        >
                          <ArrowDown size={14} />
                        </Button>
                      </span>
                    </div>
                    {openBlock === s.id && <p className="builder-block-help">{BLOCKS[s.type].help}</p>}
                    {s.enabled && openBlock === s.id && (
                      <>
                        <label>
                          {BLOCKS[s.type].title}
                          {s.type === "quote" ? (
                            <Textarea
                              maxLength={160}
                              rows={3}
                              value={s.title}
                              placeholder="Paste a customer's own words"
                              onChange={(e) => section(s.id, { title: e.target.value })}
                            />
                          ) : (
                            <Input
                              maxLength={160}
                              value={s.title}
                              onChange={(e) => section(s.id, { title: e.target.value })}
                            />
                          )}
                        </label>
                        {s.type === "hero" && s.title.length > 48 && (
                          <p className="builder-warn">
                            Short headlines look best. Try to keep it under 48 characters.
                          </p>
                        )}
                        <label>
                          {BLOCKS[s.type].text}
                          <Textarea
                            maxLength={1800}
                            rows={BLOCKS[s.type].rows ?? 2}
                            value={s.text}
                            placeholder={s.type === "values" ? "Free shipping\nEasy returns" : undefined}
                            onChange={(e) => section(s.id, { text: e.target.value })}
                          />
                        </label>
                        <BlockOptions
                          section={s}
                          site={site}
                          products={products}
                          update={(update) => section(s.id, update)}
                          imageBusy={imageBusy}
                        />
                        <SaveBlockButton section={s} defaultName={BLOCKS[s.type].name} />
                      </>
                    )}
                  </div>
                ))}
                <SavedBlockLibrary
                  names={Object.fromEntries(Object.entries(BLOCKS).map(([type, block]) => [type, block.name])) as Record<SiteSection["type"], string>}
                  canAdd={site.sections.length < MAX_SECTIONS}
                  onAdd={(saved) => {
                    if (saved.type === "story" && site.sections.some((x) => x.type === "story")) {
                      setError("This storefront already has a story block. Remove it first to add your saved one.");
                      return;
                    }
                    const id = `${saved.type}-${uid().slice(0, 8)}`;
                    change({ sections: [...site.sections, adaptSection(saved, site, id)] });
                    setFocusSection(id);
                    setOpenBlock(id);
                  }}
                />
                {site.sections.length < MAX_SECTIONS && (
                  <div className="builder-add-blocks">
                    <h3>Add a block</h3>
                    <div>
                      {(["feature", "gallery", "spotlight", "testimonials", "faq", "stats", "values", "banner", "quote", "newsletter", "story"] as const)
                        .filter((type) => type !== "story" || !site.sections.some((x) => x.type === "story"))
                        .map((type) => (
                          <Button
                            key={type}
                            variant="outline"
                            onClick={() => {
                              const id = `${type}-${uid().slice(0, 8)}`;
                              const [title, text] = BLOCKS[type].example ?? ["", ""];
                              change({ sections: [...site.sections, { id, type, enabled: true, title, text }] });
                              setFocusSection(id);
                              setOpenBlock(id);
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
              </SavedBlocksProvider>
            )}
            {step === "search" && (
              <>
                <span className="builder-kicker">08 / Found on Google</span>
                <h2>How shoppers find you.</h2>
                {hasApp("seo") ? (
                  <p>
                    Every page already has a title and description made from
                    its name and words. Write your own where you can say it
                    better; the preview shows roughly how Google lists it.
                  </p>
                ) : (
                  <p>
                    Your storefront is already search-ready: every page gets a
                    title and description made from its name and words, plus
                    product details for Google and a sitemap.
                  </p>
                )}
                {hasApp("seo") ? (
                  <>
                    <SearchChecklist issues={searchIssues} onOpen={openSearchPage} />
                    <div className="seo-page-list">
                      {searchPages.map((page) => (
                        <details
                          key={page.where}
                          id={`seo-${page.where}`}
                          className="seo-page"
                          open={openSearch === page.where}
                          onToggle={(event) => {
                            const open = (event.currentTarget as HTMLDetailsElement).open;
                            if (open) setOpenSearch(page.where);
                            else if (openSearch === page.where) setOpenSearch(null);
                          }}
                        >
                          <summary>
                            {page.label}
                            <small>{page.seo?.hidden ? "Hidden from search" : page.seo?.title || page.seo?.description ? "Your own words" : "Automatic"}</small>
                          </summary>
                          {openSearch === page.where && (
                            <SearchSettings
                              label={page.label}
                              siteName={site.name}
                              url={`${(liveUrl ?? base).replace(/\/$/, "")}${page.path}`}
                              auto={page.auto}
                              value={page.seo}
                              onChange={(seo) => setSeo(page.where, seo)}
                              image={
                                <SiteImagePicker
                                  label="Photo for shared links (optional)"
                                  onPendingChange={imageBusy}
                                  value={page.seo?.image ?? null}
                                  onChange={(image) => setSeo(page.where, { ...page.seo, image: image ?? undefined })}
                                />
                              }
                            />
                          )}
                        </details>
                      ))}
                    </div>
                    <p className="builder-hint">
                      Product pages have their own search settings in each
                      product&apos;s editor, under Search.
                    </p>
                    <h3 className="seo-section-title">Connect Google Search Console</h3>
                    <p className="builder-hint">
                      Free from Google: see which searches bring shoppers to your
                      store, and ask Google to read new pages sooner.
                    </p>
                    <SearchConsoleSetup
                      address={liveUrl ?? base}
                      value={site.googleVerification}
                      onChange={(googleVerification) => change({ googleVerification })}
                      published={!!published}
                    />
                    {feedUrl ? (
                      <>
                        <h3 className="seo-section-title">List your products on Google Shopping</h3>
                        <p className="builder-hint">
                          Free listings put your products, with photo and price, in Google&apos;s Shopping tab and
                          image results. Physical products only: Google doesn&apos;t list downloads there.
                        </p>
                        <ShoppingFeedSetup address={liveUrl ?? base} feedUrl={feedUrl} published={!!published} />
                      </>
                    ) : null}
                  </>
                ) : (
                  <AppOffer app="seo" />
                )}
              </>
            )}
            {step === "publish" && (
              <>
                <span className="builder-kicker">09 / Ready for the world</span>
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
                    [members.length > 0, "At least one product in the catalog"],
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
                  Publishing puts your catalog&apos;s products on sale too, so
                  there&apos;s nothing to publish one by one. Each product still
                  has to be ready to sell: a product that isn&apos;t stays
                  hidden, and we&apos;ll tell you what it needs.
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
                {/* The list below gives each product's reason, so the heading keeps only the first part. */}
                {fixes.length ? `${error.split(": ")[0].replace(/\.$/, "")}.` : error}
              </p>
            )}
            {message && (
              <p className="builder-success" role="status">
                <Check size={15} />
                {message}
              </p>
            )}
            {fixes.length > 0 && (
              <ul className="builder-fixes" aria-label="What each product needs">
                {fixes.map((fix) => (
                  <li key={fix.id}>
                    <span>
                      <strong>{fix.name}</strong>
                      {fix.reason}
                    </span>
                    <Button
                      variant="ghost"
                      className="text-link"
                      disabled={pending}
                      onClick={() => editProduct(fix.href)}
                    >
                      Fix this
                      <ArrowUpRight size={14} />
                    </Button>
                  </li>
                ))}
              </ul>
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
              Live preview<small>Click anything to edit it</small>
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
          <div
            className={`builder-preview-stage ${phone ? "is-phone" : ""}`}
            onClickCapture={editFromPreview}
          >
            <div className="builder-preview-browser">
              <i />
              <i />
              <i />
              <span>{site.name}</span>
            </div>
            {/* The look's variables sit above the bag drawer too, which renders outside the frame. */}
            <div className="catalog-root" style={siteVariables(site.look) as React.CSSProperties}>
            <StoreCartProvider
              storeId={storeId}
              storefrontId={initial.storefrontId ?? undefined}
              base={base}
              products={products}
              offer={shown.bagOffer}
              freeShipping={shown.freeShipping}
              demo
            >
            <SiteFrame site={shown} base={base} preview>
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
                  site={shown}
                  products={products}
                  collection={
                    step === "collections"
                      ? site.collections.at(-1)?.slug
                      : undefined
                  }
                  preview
                />
              ) : (
                <SiteHome site={shown} products={products} base={base} preview />
              )}
            </SiteFrame>
            </StoreCartProvider>
            </div>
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
/** In the studio, in place of an app's settings until the workspace installs it. */
function AppOffer({ app }: { app: AppKey }) {
  return (
    <div className="builder-app-offer">
      <p>
        <strong>{APPS[app].name}</strong> is an app. {APPS[app].tagline}
      </p>
      <InstallAppButton app={app} />
    </div>
  );
}
function XIcon() {
  return <Trash2 size={14} />;
}
