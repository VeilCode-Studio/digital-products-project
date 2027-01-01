"use client";
import { LaunchPanel } from "@/components/launch/launch-panel";
import type { ShopState } from "@/lib/shop-state";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  CircleAlert,
  Copy,
  EyeOff,
  Globe,
  History,
  Image as ImageIcon,
  LayoutTemplate,
  Package,
  Paintbrush,
  RefreshCw,
  Rocket,
  Save,
  ScrollText,
  Search,
  Sparkles,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { StudioPreview } from "./studio-preview";
import { revealInEditor } from "./fields";
import type { StudioTarget } from "@/components/storefront/studio-bridge";
import { STORE_ID } from "@/lib/store-config";
import { productPath, storePath } from "@/lib/storefront-paths";
import { Button } from "@/components/ui/button";
import type { StoreEditorData } from "@/lib/manage-stores";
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
import { SuggestionCard, sendDecision } from "@/components/change-suggestions";
import type { SuggestionReview } from "@/lib/change-suggestions-shared";
import { deliveryAsk, deliveryTextFailed, useDeliveryText } from "@/components/delivery-text";
import { correctDelivery } from "@/lib/delivery-text";
import { profitAsk, useProfitConfirm } from "@/components/profit-check";
import { MediaProvider } from "./media";
import { MediaGallery } from "./media-gallery";
import { EditorApps, EditorProducts, PageBuilder } from "./page-builder";
import type { AppKey } from "@/lib/apps";
import { effectiveRuleOf } from "@/lib/store-details";
import { parseMoney } from "@/lib/store-input";
import type { DeliveryTerms } from "@/lib/unit-margin";
import { isCjLink } from "./cj-panel";
import { supplierCall } from "./cj-shipping";
import { ProductTab } from "./product-tab";
import { BrandTab } from "./brand-tab";
import { ShippingTab } from "./shipping-tab";
import { PoliciesTab } from "./policies-tab";
import { SearchTab } from "./search-tab";
import { GoogleListingPanel } from "./google-listing";
import {
  publishProblems,
  saveProblems,
  saveRequest,
  toDraft,
  settleSaved,
  costInput,
  restoredDraft,
  typedCost,
  withGivenCosts,
  withSavedCosts,
  type SavedCost,
  type Draft,
  type Problem,
  type TabId,
} from "./draft";

const TABS: { id: TabId; label: string; icon: LucideIcon }[] = [
  { id: "product", label: "Product", icon: Package },
  { id: "page", label: "Page sections", icon: LayoutTemplate },
  { id: "media", label: "Photos", icon: ImageIcon },
  { id: "brand", label: "Brand", icon: Paintbrush },
  { id: "shipping", label: "Shipping", icon: Truck },
  { id: "policies", label: "Policies", icon: ScrollText },
  { id: "search", label: "Search", icon: Search },
  { id: "publish", label: "Publish", icon: Rocket },
];
/** Where the preview scrolls when a step opens. */
const STEP_FOCUS: Partial<Record<TabId, StudioTarget>> = { product: "product", media: "media", brand: "brand", shipping: "shipping", policies: "policies" };
const CHECKS: { tab: TabId; label: string }[] = [
  { tab: "page", label: "A hero with at least one product image" },
  { tab: "product", label: "At least one variant for sale, with a price" },
  { tab: "shipping", label: "An active US shipping rate" },
  { tab: "brand", label: "A support email" },
  { tab: "policies", label: "Store policies completed" },
];

type SaveError = { text: string; conflict: boolean; signIn?: boolean };
/** An unsaved draft kept in this browser, so a crash or closed tab doesn't lose work. */
type Backup = { revision: number; savedAt: number; draft: Draft };
const backupKey = (productId: string) => `veilcode:store-draft:${productId}`;
function readBackup(productId: string): Backup | null {
  try {
    const raw = localStorage.getItem(backupKey(productId));
    const backup = raw ? (JSON.parse(raw) as Backup) : null;
    return backup &&
      typeof backup.revision === "number" &&
      backup.draft &&
      typeof backup.draft === "object"
      ? backup
      : null;
  } catch {
    return null;
  }
}
function writeBackup(productId: string, backup: Backup | null) {
  try {
    if (backup)
      localStorage.setItem(backupKey(productId), JSON.stringify(backup));
    else localStorage.removeItem(backupKey(productId));
  } catch {
    /* Private browsing or a full quota: the editor still works, just without the backup. */
  }
}
const backupTime = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirm,
  onConfirm,
  pending,
  icon,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirm: string;
  onConfirm: () => void;
  pending?: boolean;
  icon: React.ReactNode;
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
    >
      <AlertDialogContent className="confirm-dialog">
        <span className="confirm-dialog-icon danger">{icon}</span>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="button secondary" disabled={pending}>
            Keep editing
          </AlertDialogCancel>
          <AlertDialogAction
            type="button"
            className="button danger"
            disabled={pending}
            onClick={onConfirm}
          >
            {confirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** The suggestion as unsaved edits: stock is compared with what this page loaded, and shipping rates stay as they are. */
function settleSuggested(draft: Draft, baseline: Draft, suggested: StoreEditorData["variants"]): Draft {
  // A suggestion that says nothing about a cost leaves the one that's saved.
  const says = new Map(suggested.map((variant) => [variant.id, variant]));
  const seen = new Map(baseline.variants.map((variant) => [variant.id, variant]));
  return { ...draft, status: baseline.status, profiles: baseline.profiles, variants: draft.variants.map((variant) => { const was = seen.get(variant.id); const said = says.get(variant.id); return { ...variant, stockSeen: was?.stockSeen ?? null, costSeen: was?.costSeen ?? null, shippingSeen: was?.shippingSeen ?? null, costSource: was?.costSource ?? null, ...(was && said?.unit_cost === undefined ? { cost: was.cost } : {}), ...(was && said?.supplier_shipping === undefined ? { shipping: was.shipping } : {}) }; }) };
}

async function postSave(body: Record<string, unknown>) {
  const response = await fetch("/api/admin/stores", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { response, result: await response.json().catch(() => ({})) };
}

export function StoreEditor({ data, suggestion = null, apps = null, liveUrl }: {
  data: StoreEditorData;
  /** A change an assistant suggested to this live product, waiting for the owner. */
  suggestion?: SuggestionReview | null;
  /** Installed apps (lib/apps.ts). */
  apps?: readonly AppKey[] | null;
  /** The store's public address when it loaded: its custom domain, or its page on the platform. */
  liveUrl?: string;
}) {
  const productId = data.product.id;
  // The workspace whose folder the store's media sits in: checks against any other would refuse every file.
  const storeId = data.product.storeId ?? STORE_ID;
  const [baseline, setBaseline] = useState<Draft>(() => toDraft(data));
  const [draft, setDraft] = useState<Draft>(baseline);
  const [revision, setRevision] = useState(data.product.revision);
  // Shoppers waiting on sold-out options (Back-in-stock alerts); a save emails those with stock again.
  const [waiting, setWaiting] = useState(data.waiting ?? {});
  const [saved, setSaved] = useState({
    slug: data.product.slug,
    status: data.product.status,
  });
  const [tab, setTab] = useState<TabId>("product");
  const [shop, setShop] = useState<ShopState>(data.shop);
  const [saving, setSaving] = useState<"save" | "publish" | "unpublish" | null>(
    null,
  );
  const [error, setError] = useState<SaveError | null>(null);
  const [reveal, setReveal] = useState<{ section: number; at: number } | null>(
    null,
  );
  const [suggested, setSuggested] = useState(suggestion);
  // The suggestion was opened here to edit: saving it settles it.
  const [usingSuggestion, setUsingSuggestion] = useState(false);
  const [previewVersion, setPreviewVersion] = useState(0);
  const [confirm, setConfirm] = useState<"discard" | "unpublish" | null>(null);
  const [restorable, setRestorable] = useState<Backup | null>(null);
  // The phone preview shows the saved store, or once the owner edits, their unsaved draft.
  const [livePreview, setLivePreview] = useState<{
    version: number;
    state: "idle" | "sending" | "blocked";
  }>({ version: 0, state: "idle" });
  const heading = useRef<HTMLElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // What the preview scrolls to: the step or section the owner just opened.
  const [focus, setFocus] = useState<{ target: StudioTarget; at: number } | null>(null);
  // Whether this visit has sent the preview a draft (then a discard must send the saved store back).
  const sentPreview = useRef(false);

  const update = useCallback(
    (change: (draft: Draft) => Draft) => setDraft(change),
    [],
  );
  const dirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(baseline),
    [draft, baseline],
  );
  const changedProfiles = useMemo(
    () =>
      draft.profiles.filter((profile) => {
        const before = baseline.profiles.find(
          (entry) => entry.id === profile.id,
        );
        return !before || JSON.stringify(before) !== JSON.stringify(profile);
      }),
    [draft.profiles, baseline.profiles],
  );
  const problems = useMemo(
    () => saveProblems(draft, storeId, productId, changedProfiles),
    [draft, storeId, productId, changedProfiles],
  );
  const readiness = useMemo(
    () => publishProblems(draft, storeId, productId, data.sharedSupportEmail),
    [draft, storeId, productId, data.sharedSupportEmail],
  );
  const pageProblem =
    problems.find((problem) => problem.tab === "page") ?? null;
  const usage = useMemo(
    () =>
      JSON.stringify([
        draft.page,
        draft.brand.logoPath,
        draft.variants.map((variant) => variant.image),
      ]),
    [draft.page, draft.brand.logoPath, draft.variants],
  );
  const used = useCallback(
    (path: string) => usage.includes(JSON.stringify(path)),
    [usage],
  );
  // Who pays US delivery on one, for the profit shown beside each cost.
  const termsFor = useCallback((price: number): DeliveryTerms => {
    const own = !data.product.storefrontId || !!draft.own?.includes("shipping");
    const rule = effectiveRuleOf(own ? draft.usShipping : data.storeDetails?.shipping, data.accountRule ?? "supplier");
    const goal = data.product.storefrontId ? data.freeShippingFrom ?? null : apps?.includes("free_shipping") ? draft.page.freeShipping?.threshold ?? null : null;
    const rates = draft.profiles.find((profile) => profile.id === draft.shippingProfileId)?.rates.filter((rate) => rate.market === "US" && rate.active).map((rate) => parseMoney(rate.amount)).filter(Number.isFinite) ?? [];
    return { paidBy: rule === "free" || (goal !== null && price >= goal) ? "store" : rule === "rates" ? "own-rate" : "buyer", ownRate: rates.length ? Math.min(...rates) : null };
  }, [data, apps, draft.own, draft.usShipping, draft.page.freeShipping, draft.profiles, draft.shippingProfileId]);
  const published = saved.status === "published";
  // Published isn't always on sale: a storefront product also needs its storefront, and shows as Hidden without it.
  const hidden = published && shop !== "live" && shop !== "draft";

  // Open the tab named in the address (#page), and keep it there as tabs change.
  useEffect(() => {
    const requested = window.location.hash.slice(1);
    // #google opens the Google product details, which sit in the Search step (linked from the Google app's checks).
    const target = requested === "google" ? "search" : requested;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the hash is only readable after hydration
    if (TABS.some((entry) => entry.id === target)) setTab(target as TabId);
    if (requested === "google") window.setTimeout(() => revealInEditor(document.getElementById("se-google")), 350);
  }, []);
  const choose = useCallback((next: TabId) => {
    setTab(next);
    window.history.replaceState(null, "", `#${next}`);
    // The new step's settings start at the top of the panel: bring it back if the page scrolled past it.
    const top = panel.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) panel.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);
  /** A step chosen in the sidebar: open it, and show its part of the page. */
  const openStep = useCallback((next: TabId) => {
    choose(next);
    const target = STEP_FOCUS[next];
    if (target) setFocus({ target, at: Date.now() });
  }, [choose]);
  /** A click in the preview opens what edits it. */
  const sections = draft.page.sections;
  const storefrontId = data.product.storefrontId;
  const storefront = storefrontId && data.storeDetails ? { id: storefrontId, details: data.storeDetails } : null;
  const editFromPreview = useCallback((target: StudioTarget) => {
    setError(null);
    if (target.startsWith("section:")) {
      const index = sections.findIndex((section) => section.id === target.slice(8));
      if (index < 0) return;
      choose("page");
      setReveal({ section: index, at: Date.now() });
      return;
    }
    if (target === "brand" && storefrontId) {
      toast("This product uses its storefront's brand", {
        description: "Change the name, logo and colours in the storefront studio.",
        // A new tab, so unsaved edits here stay put.
        action: { label: "Open studio", onClick: () => window.open(`/admin/site/${storefrontId}`, "_blank", "noopener") },
      });
      return;
    }
    choose(target as TabId);
  }, [sections, storefrontId, choose]);
  const focusSection = useCallback((id: string) => setFocus({ target: `section:${id}`, at: Date.now() }), []);

  // Offer to bring back a draft this browser kept from an earlier visit.
  useEffect(() => {
    const backup = readBackup(productId);
    if (backup && JSON.stringify(backup.draft) !== JSON.stringify(baseline))
      // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only readable after hydration
      setRestorable(backup);
    else writeBackup(productId, null);
    // Only on first load: later saves and discards clear the backup themselves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId]);

  // Keep the backup current while there are unsaved changes, and drop it once there are none.
  useEffect(() => {
    if (restorable) return;
    const id = window.setTimeout(
      () =>
        writeBackup(
          productId,
          dirty ? { revision, savedAt: Date.now(), draft } : null,
        ),
      600,
    );
    return () => window.clearTimeout(id);
  }, [draft, dirty, revision, productId, restorable]);

  // Live preview: a moment after the owner stops editing, send the draft and reload the phone preview.
  useEffect(() => {
    // Unchanged and never sent: the frame already shows the saved store.
    if (!dirty && !sentPreview.current) return;
    // A draft that wouldn't save isn't sent; the note under the preview says why (derived below).
    if (problems.length) return;
    const controller = new AbortController();
    const id = window.setTimeout(async () => {
      setLivePreview((current) => ({ ...current, state: "sending" }));
      try {
        const body = {
          ...saveRequest(draft, productId, revision, [], draft.status),
          action: "preview",
        };
        const response = await fetch("/api/admin/stores", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (response.ok) sentPreview.current = true;
        setLivePreview((current) => ({
          version: response.ok ? current.version + 1 : current.version,
          state: response.ok ? "idle" : "blocked",
        }));
      } catch {
        if (!controller.signal.aborted)
          setLivePreview((current) => ({ ...current, state: "blocked" }));
      }
    }, 900);
    return () => {
      window.clearTimeout(id);
      controller.abort();
    };
  }, [draft, dirty, problems.length, productId, revision]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const showProblem = useCallback((problem: Problem) => {
    setError({ text: problem.text, conflict: false });
    setTab(problem.tab);
    window.history.replaceState(null, "", `#${problem.tab}`);
    if (problem.section !== undefined && problem.section >= 0)
      setReveal({ section: problem.section, at: Date.now() });
  }, []);

  const { ask: askProfit, dialog: profitDialog } = useProfitConfirm("free-shipping");
  const { ask: askDelivery, dialog: deliveryDialog } = useDeliveryText();
  const [choosingCj, setChoosingCj] = useState(false);
  /** Fills in what the supplier charges, then says which options still have no cost. The save is already done, so this never fails it. */
  const fillCosts = useCallback(async (sent: Draft, changed: string[]) => {
    let costs: SavedCost[] = [], unmatched = 0, start = 0, failed = false;
    try {
      for (let round = 0; round < 8; round++) {
        const answer = await supplierCall<{ unmatched: number; remaining: number; next?: number; costs: SavedCost[] }>({ action: "record-costs", productId, changed, start });
        costs = answer.costs; unmatched += answer.unmatched;
        if (!answer.remaining || (answer.next ?? 0) <= start) break;
        start = answer.next!;
      }
    } catch { failed = true; }
    if (costs.length) { setBaseline((current) => withSavedCosts(current, costs)); setDraft((current) => withSavedCosts(current, costs)); }
    const known = new Map(costs.map((row) => [row.id, row.unit_cost ?? null]));
    const missing = sent.variants.filter((variant) => variant.active && isCjLink(variant.supplierUrl) && (known.has(variant.id) ? known.get(variant.id) === null : costInput(variant.cost) === null)).length;
    if (!missing) return;
    const what = missing === 1 ? "1 option has no cost yet" : `${missing} options have no cost yet`;
    if (unmatched) toast.warning(what, {
      id: "cj-costs", duration: 20_000,
      description: `Choose which CJ option ${missing === 1 ? "it is" : "each one is"}, and PodStore fills in the price and shows your profit.`,
      action: { label: "Choose options", onClick: () => { choose("product"); setChoosingCj(true); window.setTimeout(() => document.getElementById("se-cj")?.scrollIntoView({ block: "start" }), 60); } },
    });
    else if (failed) toast.warning(what, { id: "cj-costs", duration: 12_000, description: "CJ didn't answer. Save again in a few minutes, or type what you pay under Your cost." });
  }, [productId, choose]);
  const save = useCallback(
    async (status: Draft["status"] = draft.status) => {
      if (saving) return false;
      if (problems.length) {
        showProblem(problems[0]);
        return false;
      }
      let sent: Draft = { ...draft, status };
      setSaving(
        status === draft.status
          ? "save"
          : status === "published"
            ? "publish"
            : "unpublish",
      );
      setError(null);
      try {
        let { response, result } = await postSave(saveRequest(sent, productId, revision, changedProfiles, status));
        let answered: Record<string, unknown> = {};
        const texts = deliveryAsk(response.status, result);
        if (texts) {
          const corrections = await askDelivery(texts, status === "published");
          if (!corrections) return false;
          answered = { deliveryText: { corrections } };
          // This product's corrections go into the draft too, so the editor shows what was saved.
          const own = corrections.filter((entry) => entry.productId === productId);
          sent = correctDelivery(sent, own); setDraft((current) => correctDelivery(current, own));
          ({ response, result } = await postSave({ ...saveRequest(sent, productId, revision, changedProfiles, status), ...answered }));
        }
        for (let ask = profitAsk(response.status, result); ask; ask = profitAsk(response.status, result)) {
          // Costs given here go into the draft, as an option may not be saved yet. Then it's checked again with them.
          const answer = await askProfit(ask, "Make this free-shipping amount live?", "Go ahead", (typed) => {
            sent = withGivenCosts(sent, typed); setDraft((current) => withGivenCosts(current, typed));
          });
          if (!answer) return false;
          ({ response, result } = await postSave({ ...saveRequest(sent, productId, revision, changedProfiles, status), ...answered, ...(answer === "go" ? { acknowledged: true } : {}) }));
        }
        if (!response.ok) {
          setError(
            response.status === 401
              ? {
                  text: "You've been signed out. Sign in again in a new tab, then come back and save: your changes are still here.",
                  conflict: false,
                  signIn: true,
                }
              : {
                  text:
                    result.error ||
                    "Couldn't save. Your changes are still here; please try again.",
                  conflict:
                    response.status === 409 &&
                    /another tab|elsewhere/.test(result.error ?? ""),
                },
          );
          heading.current?.scrollIntoView({
            behavior: "smooth",
            block: "start",
          });
          return false;
        }
        // Fill in what the supplier charges for new or re-matched options. Never blocks the save, or replaces a cost just typed.
        const suppliers = () => { if (sent.variants.some((variant) => variant.supplierSku.startsWith("printful:") || /cjdropshipping\.com\//i.test(variant.supplierUrl))) {
          const before = new Map(baseline.variants.map((variant) => [variant.id, variant.supplierSku]));
          const changed = sent.variants.filter((variant) => before.has(variant.id) && before.get(variant.id) !== variant.supplierSku && !typedCost(variant)).map((variant) => variant.id);
          void fillCosts(sent, changed);
        } };
        if (usingSuggestion && suggested) {
          setUsingSuggestion(false); setSuggested(null);
          void sendDecision(suggested.id, "used").catch(() => {});
        }
        const costsSaved = !result.costsNotSaved;
        setBaseline(settleSaved(sent, sent, costsSaved));
        writeBackup(productId, null);
        setDraft((current) => settleSaved({ ...current, status }, sent, costsSaved));
        if (costsSaved) suppliers();
        else toast.warning("Your costs weren't saved", { description: "Everything else was. Press Save again to save what you typed under Your cost.", duration: 12_000 });
        if (result.deliveryTextFailed) toast.warning(deliveryTextFailed(result.deliveryTextFailed), { duration: 12_000 });
        setRevision(result.revision);
        setSaved({ slug: result.slug, status });
        if (result.alerted > 0) {
          setWaiting((current) => Object.fromEntries(Object.entries(current).filter(([id]) => sent.variants.find((variant) => variant.id === id)?.stock.trim() === "0")));
          toast.success(`Emailed ${result.alerted} ${result.alerted === 1 ? "shopper" : "shoppers"} that it's back in stock`);
        }
        setPreviewVersion((version) => version + 1);
        toast.success(
          status === "published" && saved.status !== "published"
            ? data.product.storefrontId ? "Product published" : "Your store is live"
            : status === "draft" && saved.status === "published"
              ? "Store unpublished"
              : "Store saved",
          {
            description:
              status === "published"
                ? data.product.storefrontId && shop !== "live"
                  ? "The Publish step shows whether shoppers can open it."
                  : "Visitors see these changes straight away."
                : "Only you can see this draft.",
          },
        );
        return true;
      } catch {
        setError({
          text: "Couldn't reach the server. Check your connection; your changes are still here.",
          conflict: false,
        });
        return false;
      } finally {
        setSaving(null);
      }
    },
    [
      saving,
      problems,
      askDelivery,
      draft,
      baseline.variants,
      suggested,
      usingSuggestion,
      productId,
      revision,
      changedProfiles,
      saved.status,
      showProblem,
      shop,
      data.product.storefrontId,
      askProfit,
      fillCosts,
    ],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (dirty) void save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dirty, save]);

  // The page in this workspace's own namespace (the studio previews it outside any storefront frame).
  const pagePath = `${storePath(storeId)}/s/${encodeURIComponent(saved.slug)}`;
  // Where shoppers find it: inside its storefront, when it belongs to one.
  const livePath = productPath({ store_id: storeId, storefront_id: data.product.storefrontId, kind: "physical", slug: saved.slug });
  // The full address, on the store's own domain when it's connected: that store's front page, or the product's page in its storefront.
  const own = liveUrl ? new URL(liveUrl) : null;
  const shareUrl = own && own.pathname === "/" ? own.href : own?.pathname.startsWith("/s/") ? new URL(`/s/${encodeURIComponent(saved.slug)}`, own).href : own ? new URL(livePath, own).href : null;
  const previewPath = `${pagePath}?preview=1`;
  // Once this visit has sent a draft, the frame shows the latest one; edits then redraw it in place.
  const framePath = `${previewPath}&studio=1${livePreview.version > 0 ? "&draft=1" : ""}`;
  const tabHasProblem = (id: TabId) =>
    problems.some((problem) => problem.tab === id);
  const ready = !readiness.length && !problems.length;

  // The first variant linked to a CJ product page: the media library can import that product's photos.
  const cjUrl =
    draft.variants.find((variant) =>
      /^https:\/\/([a-z0-9-]+\.)*cjdropshipping\.com\//i.test(
        variant.supplierUrl,
      ),
    )?.supplierUrl ?? null;
  const hero = draft.page.sections.find((section) => section.type === "hero");
  const heroGallery = hero?.type === "hero" ? hero.data.media : null;
  return (
    <MediaProvider
      productId={productId}
      mediaBase={data.mediaBase}
      initial={data.media}
      used={used}
      cjUrl={cjUrl}
    >
      <div className="se se-studio site-builder">
        {profitDialog}{deliveryDialog}
        <Link
          href={
            data.product.storefrontId
              ? `/admin/site/${data.product.storefrontId}`
              : "/admin/stores"
          }
          className="back-link"
        >
          <ArrowLeft size={15} aria-hidden />
          {data.product.storefrontId
            ? "Back to storefront catalog"
            : "All single-product stores"}
        </Link>
        <header className="builder-top" ref={heading}>
          <div>
            <span className="eyebrow">
              {data.product.storefrontId ? "STOREFRONT PRODUCT STUDIO" : "YOUR STORE STUDIO"}
            </span>
            <h1>
              {draft.name || "Untitled store"}{" "}
              <span className={`badge ${published ? "published" : "draft"}`}>
                {hidden ? "Hidden" : published ? "Live" : "Draft"}
              </span>
            </h1>
            <p>One product, one page. Every detail, your way.</p>
          </div>
          <div>
            <span className="builder-save-state" aria-live="polite">
              {saving
                ? "Saving…"
                : dirty
                  ? published
                    ? "Unsaved · saving updates the live store"
                    : "Unsaved changes"
                  : published
                    ? hidden ? "Not visible to shoppers yet" : "Live · all changes saved"
                    : "Draft · all changes saved"}
            </span>
            {dirty && (
              <Button
                type="button"
                variant="outline"
                className="button secondary"
                disabled={!!saving}
                onClick={() => setConfirm("discard")}
              >
                Discard
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className="button secondary"
              disabled={!dirty || !!saving}
              onClick={() => save()}
            >
              {dirty ? <Save size={15} aria-hidden /> : <Check size={15} aria-hidden />}
              {saving === "save" ? "Saving…" : dirty ? "Save changes" : "Saved"}
            </Button>
            <Button
              nativeButton={false}
              render={
                <Link
                  href={`/admin/domains?product=${encodeURIComponent(data.product.storefrontId ? "storefront:" + data.product.storefrontId : productId)}`}
                />
              }
              variant="outline"
              className="button secondary"
            >
              <Globe size={15} aria-hidden />
              Domains
            </Button>
            <Button
              nativeButton={false}
              render={
                <a
                  href={published && !dirty ? livePath : previewPath}
                  target="_blank"
                  rel="noopener noreferrer"
                />
              }
              variant="outline"
              className="button secondary"
            >
              {published && !dirty ? "Visit store" : "Preview"}
              <ArrowUpRight size={15} aria-hidden />
            </Button>
          </div>
        </header>

        {suggested && !usingSuggestion && (
          <div className="cs-in-editor">
            <SuggestionCard
              review={{ ...suggested, outOfDate: suggested.outOfDate || revision !== data.product.revision }}
              blocked={dirty ? "Save or discard your own changes first." : undefined}
              onDone={() => setSuggested(null)}
              onEdit={() => {
                const { document } = suggested;
                setDraft(settleSuggested(toDraft({ ...data, product: { ...data.product, ...(document as Partial<StoreEditorData["product"]>), id: productId }, variants: document.variants as StoreEditorData["variants"] }), baseline, document.variants as StoreEditorData["variants"]));
                setUsingSuggestion(true);
                toast("The suggestion is open below", { description: "Nothing is saved yet. Change what you like, then save." });
              }}
            />
          </div>
        )}

        {restorable && (
          <div className="se-restore" role="status">
            <History size={16} aria-hidden />
            <span>
              Unsaved changes from{" "}
              {backupTime.format(new Date(restorable.savedAt))} were kept in
              this browser.
              {restorable.revision !== revision
                ? " The store has been saved since, so restoring brings back your older edits."
                : ""}
            </span>
            <button
              type="button"
              className="button primary small"
              onClick={() => {
                // Drafts kept before a new field existed take that field from the saved product.
                setDraft(restoredDraft(baseline, restorable.draft));
                setRestorable(null);
                toast.success("Changes restored", {
                  description: "Review them, then save.",
                });
              }}
            >
              Restore
            </button>
            <button
              type="button"
              className="button secondary small"
              onClick={() => {
                writeBackup(productId, null);
                setRestorable(null);
              }}
            >
              Dismiss
            </button>
          </div>
        )}
        {data.pageProblem && (
          <p className="form-error" role="alert">
            The saved page had a problem ({data.pageProblem}). Fix it on the
            Page tab; saving replaces the page.
          </p>
        )}
        {error && (
          <div className="form-error se-error" role="alert">
            <CircleAlert size={16} aria-hidden />
            <span>{error.text}</span>
            {error.conflict && (
              <button
                type="button"
                className="button secondary small"
                onClick={() => window.location.reload()}
              >
                <RefreshCw size={14} aria-hidden />
                Reload
              </button>
            )}
            {error.signIn && (
              <a
                className="button secondary small"
                href="/admin/login"
                target="_blank"
                rel="noopener"
              >
                Sign in in a new tab
                <ArrowUpRight size={14} aria-hidden />
              </a>
            )}
          </div>
        )}

        <div className="builder-workspace">
          <aside className="builder-controls">
            <nav aria-label="Store editor">
              {TABS.filter(
                (entry) => !data.product.storefrontId || entry.id !== "brand",
              ).map(({ id, label, icon: Icon }, index) => (
                <Button
                  key={id}
                  variant="ghost"
                  className={tab === id ? "is-active" : ""}
                  aria-current={tab === id ? "step" : undefined}
                  onClick={() => openStep(id)}
                >
                  <Icon size={16} />
                  <span>{label}</span>
                  {tabHasProblem(id) && (
                    <span className="se-dot" aria-label="needs attention" />
                  )}
                  {id === "publish" && !published && readiness.length > 0 ? (
                    <span className="se-tab-count" aria-label={`${readiness.length} to do`}>
                      {readiness.length}
                    </span>
                  ) : (
                    <small>{String(index + 1).padStart(2, "0")}</small>
                  )}
                </Button>
              ))}
            </nav>
            <div className="ss-panel" ref={panel}>
            {tab === "product" && (
              <ProductTab
                draft={draft}
                update={update}
                published={published}
                savedSlug={saved.slug}
                waiting={waiting}
                terms={termsFor}
                choosingCj={choosingCj}
                onCjChosen={() => setChoosingCj(false)}
              />
            )}
            {tab === "page" && (
              <section className="workspace-panel form-panel">
                <div className="form-section-heading">
                  <span className="step-number">01</span>
                  <div>
                    <h2>Store page</h2>
                    <p>
                      Sections from top to bottom. Open one to edit it; switch
                      it off to hide it without losing it.
                    </p>
                  </div>
                </div>
                <EditorApps.Provider value={apps}>
                <EditorProducts.Provider value={data.relatedChoices ?? []}>
                <PageBuilder
                  page={draft.page}
                  problem={
                    pageProblem
                      ? {
                          section: pageProblem.section ?? -1,
                          text: pageProblem.text,
                        }
                      : null
                  }
                  reveal={reveal}
                  onOpen={focusSection}
                  onChange={(change) =>
                    update((current) => ({
                      ...current,
                      page: change(current.page),
                    }))
                  }
                />
                </EditorProducts.Provider>
                </EditorApps.Provider>
              </section>
            )}
            {tab === "brand" && (
              <BrandTab
                draft={draft}
                update={update}
                serverPixels={data.tiktokServerPixels}
                metaServerPixels={data.metaServerPixels}
              />
            )}
            {tab === "shipping" && (
              <ShippingTab productId={productId} draft={draft} update={update} apps={apps} standalone={!data.product.storefrontId} storefront={storefront} accountRule={data.accountRule} />
            )}
            {tab === "policies" && (
              <PoliciesTab
                draft={draft}
                update={update}
                previewBase={pagePath}
                storefront={storefront}
              />
            )}
            {tab === "search" && (<>
              <SearchTab
                draft={draft}
                update={update}
                url={livePath}
                apps={apps}
                // Storefront products are connected to Google with their storefront, in the studio.
                place={data.product.storefrontId ? undefined : data.product.id}
              />
              <GoogleListingPanel draft={draft} update={update} />
            </>)}
            {tab === "media" && (
              <section className="workspace-panel form-panel">
                <div className="form-section-heading">
                  <span className="step-number">01</span>
                  <div>
                    <h2>Media</h2>
                    <p>
                      Every image, GIF and video for this store. Videos get a
                      poster frame automatically.
                    </p>
                  </div>
                </div>
                <MediaGallery
                  gallery={heroGallery}
                  options={draft.options}
                  max={12}
                  onAddOptions={() => {
                    choose("product");
                    // Once the Product tab has rendered, bring its Options section into view.
                    setTimeout(() => revealInEditor(document.getElementById("se-options")), 60);
                  }}
                  onChange={(media) =>
                    update((current) => ({
                      ...current,
                      page: {
                        ...current.page,
                        sections: current.page.sections.map((section) =>
                          section.type === "hero"
                            ? { ...section, data: { ...section.data, media } }
                            : section,
                        ),
                      },
                    }))
                  }
                />
              </section>
            )}
            {tab === "publish" && (
              <section className="workspace-panel form-panel">
                <div className="form-section-heading">
                  <span className="step-number">
                    <Rocket size={15} aria-hidden />
                  </span>
                  <div>
                    <h2>
                      {data.product.storefrontId
                        ? hidden ? "Ready, but shoppers can’t see it" : published ? "On sale in your storefront" : "Sells with your storefront"
                        : published ? "Your store is live" : "Publish your store"}
                    </h2>
                    <p>
                      {hidden
                        ? "Its storefront decides when shoppers can open it. See below."
                        : published
                        ? "Saved changes go live straight away."
                        : data.product.storefrontId
                          ? "No need to publish it here: publishing its storefront puts it on sale once everything below is in place."
                          : "Everything below must be in place before the store can take payments."}
                    </p>
                  </div>
                </div>
                <ul className="se-checklist">
                  {CHECKS.map((check) => {
                    const missing = readiness.filter(
                      (problem) => problem.tab === check.tab,
                    );
                    return (
                      <li
                        key={check.tab}
                        className={missing.length ? "is-missing" : "is-done"}
                      >
                        <span className="se-check-mark" aria-hidden>
                          {missing.length ? "" : <Check size={13} />}
                        </span>
                        <div>
                          <strong>
                            {check.label}
                            <span className="sr-only">
                              {missing.length ? ": missing" : ": done"}
                            </span>
                          </strong>
                          {missing.map((problem) => (
                            <span key={problem.text} className="field-help">
                              {problem.text}
                            </span>
                          ))}
                        </div>
                        {missing.length > 0 && (
                          <button
                            type="button"
                            className="se-text-button"
                            onClick={() => choose(check.tab)}
                          >
                            Fix
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {problems.length > 0 && (
                  <p className="form-error">
                    {problems.length === 1
                      ? "One thing needs"
                      : `${problems.length} things need`}{" "}
                    fixing before you can save: {problems[0].text}{" "}
                    <button
                      type="button"
                      className="se-text-button"
                      onClick={() => showProblem(problems[0])}
                    >
                      Show me
                    </button>
                  </p>
                )}
                {published && <LaunchPanel productId={productId} refresh={revision} onState={setShop} />}
                {published ? (
                  <div className="se-live">
                    <p>
                      <Globe size={16} aria-hidden />
                      <span>
                        {hidden ? "Its address will be" : "Live at"}{" "}
                        <a
                          href={shareUrl ?? livePath}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {(shareUrl ?? livePath).replace(/^https?:\/\//, "").replace(/\/$/, "")}
                        </a>
                      </span>
                      <button
                        type="button"
                        className="se-text-button"
                        onClick={async () => {
                          await navigator.clipboard.writeText(
                            shareUrl ?? `${window.location.origin}${livePath}`,
                          );
                          toast.success("Link copied");
                        }}
                      >
                        <Copy size={13} aria-hidden />
                        Copy link
                      </button>
                    </p>
                    <button
                      type="button"
                      className="button secondary"
                      disabled={!!saving}
                      onClick={() => setConfirm("unpublish")}
                    >
                      <EyeOff size={16} aria-hidden />
                      Unpublish
                    </button>
                  </div>
                ) : (
                  <div className="se-publish">
                    <button
                      type="button"
                      className="button primary"
                      disabled={!ready || !!saving}
                      onClick={() => save("published")}
                    >
                      <Rocket size={16} aria-hidden />
                      {saving === "publish"
                        ? "Publishing…"
                        : dirty
                          ? "Save and publish"
                          : "Publish store"}
                    </button>
                    <span className="field-help">
                      {!ready
                        ? "Finish the steps above to publish."
                        : data.product.storefrontId
                          ? "Publishing its storefront does this for you. Publish here only to put it on sale in a storefront that is already live with it in the catalog."
                          : "Publishing saves your changes and makes the store visible to everyone."}
                    </span>
                  </div>
                )}
                <div className="se-assistant">
                  <Sparkles size={15} aria-hidden />
                  <p>
                    Claude, ChatGPT or Codex can draft this store for you: copy,
                    sections, reviews you received, images.{" "}
                    <Link href="/admin/connections?tab=assistants">Connect an assistant</Link>,
                    then ask it to edit <strong>{livePath}</strong>. It saves a
                    draft; you review and publish.
                  </p>
                </div>
              </section>
            )}
            </div>
          </aside>

          <StudioPreview
            src={framePath}
            title={draft.name || "Your store"}
            refresh={livePreview.version + previewVersion}
            focus={focus}
            onEdit={editFromPreview}
            note={
              !dirty
                ? "Up to date. Drafts stay private until you publish."
                : problems.length || livePreview.state === "blocked"
                  ? "Fix the highlighted problem to see your latest changes here."
                  : livePreview.state === "sending"
                    ? "Updating…"
                    : "Showing your unsaved changes. Only you can see them."
            }
          />
        </div>

        <ConfirmDialog
          open={confirm === "discard"}
          onOpenChange={(open) => setConfirm(open ? "discard" : null)}
          icon={<RefreshCw size={20} aria-hidden />}
          title="Discard your changes?"
          description="Everything since your last save is undone. Uploaded media stays in the library."
          confirm="Discard changes"
          onConfirm={() => {
            setDraft(baseline);
            setUsingSuggestion(false);
            setError(null);
            setConfirm(null);
            writeBackup(productId, null);
          }}
        />
        <ConfirmDialog
          open={confirm === "unpublish"}
          onOpenChange={(open) => setConfirm(open ? "unpublish" : null)}
          icon={<EyeOff size={20} aria-hidden />}
          pending={saving === "unpublish"}
          title="Unpublish this store?"
          description="Visitors, including anyone arriving from your ads, will see a not-found page until you publish again. Orders already placed aren't affected."
          confirm={saving === "unpublish" ? "Unpublishing…" : "Unpublish"}
          onConfirm={async () => {
            if (await save("draft")) setConfirm(null);
          }}
        />
      </div>
    </MediaProvider>
  );
}
