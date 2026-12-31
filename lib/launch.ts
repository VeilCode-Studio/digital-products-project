import "server-only";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { getCatalogProduct } from "./catalog";
import { getStorefrontRecord } from "./storefronts";
import { saveStoreSite } from "./store-sites";
import { uncostedInStorefront } from "./uncosted";
import { confirmDelivery, prepareCorrections, storefrontDelivery, type DeliveryAnswer } from "./delivery-check";
import { confirmProfit, publishedGoalCheck } from "./profit-check";
import { installedApps } from "./workspace-apps";
import { STANDALONE, brandCount } from "./audience-lists";
import { audienceSummary, campaignSending } from "./campaigns";
import { googleListings } from "./google-listings";
import { linkAddresses } from "./short-links";
import { shopState, type ShopState } from "./shop-state";
import { loadTicks } from "./checklist-ticks";
import type { AppKey } from "./apps";
import type { CatalogProduct } from "./catalog.types";
import type { StorefrontRecord } from "./storefront-record.types";
import type { EmailCampaign, ShortLink } from "./database.types";
import type { PopupCampaign } from "./popups-shared";
import type { PinterestPinRow } from "./pinterest";

// "Get your first sale" (components/launch): where one product stands with each way of promoting it, read from
// the tools themselves. Nothing here creates, sends or publishes; each step opens its own tool.

export type LaunchKey = "link" | "pin" | "email" | "popup" | "bag" | "google";
export type LaunchStep = {
  key: LaunchKey;
  /** done: working now. todo: ready to do. fix: something is missing first. none: doesn't apply to this product. */
  status: "done" | "todo" | "fix" | "none";
  text: string;
  action?: { label: string; href: string };
  /** The app to install before this can be used. */
  install?: AppKey;
  /** The tool couldn't be read, so nothing is known. */
  failed?: boolean;
  /** The merchant said this one isn't for them. */
  skipped?: boolean;
  /** Something to copy, such as the short link. */
  copy?: string;
};
export type LaunchStatus = {
  product: { id: string; name: string; storefrontId: string | null };
  storefront: { id: string; name: string } | null;
  /** Whose checklist these steps are on: the storefront, or the product when it stands alone. */
  scope: string;
  state: ShopState;
  steps: LaunchStep[];
};

const list = async <T,>(query: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> => {
  const { data, error } = await query;
  if (error) throw new Error("Could not load a promotion tool");
  return (data ?? []) as T[];
};
/** One tool being down shows as that step only; the rest still load. */
const safely = async (key: LaunchKey, step: () => Promise<LaunchStep>): Promise<LaunchStep> => {
  try { return await step(); }
  catch (error) {
    console.error(`Launch step ${key} unavailable`, error instanceof Error ? error.message.slice(0, 160) : "");
    return { key, status: "none", failed: true, text: "Couldn't be checked just now. Reload in a moment." };
  }
};

/** One read shared by every store being checked, made only when a step needs it. */
const once = <T,>(load: () => Promise<T>) => { let made: Promise<T> | undefined; return () => (made ??= load()); };

/** What the workspace's promotion tools hold, read at most once however many stores are checked. */
export function launchFacts(storeId: string) {
  const db = getSupabase();
  const rows = <T,>(query: () => PromiseLike<{ data: unknown; error: unknown }>) => once(() => list<T>(query()));
  return {
    apps: once(() => installedApps(storeId)),
    links: rows<ShortLink>(() => db.from("short_links").select("*").eq("store_id", storeId).eq("active", true).order("created_at", { ascending: false })),
    addresses: once(() => linkAddresses(storeId)),
    pinterest: rows<{ status: string }>(() => db.from("pinterest_connections").select("status").eq("store_id", storeId)),
    pins: rows<PinterestPinRow>(() => db.from("pinterest_pins").select("*").eq("store_id", storeId)),
    campaigns: rows<EmailCampaign>(() => db.from("email_campaigns").select("*").eq("store_id", storeId)),
    audience: once(() => audienceSummary(storeId)),
    sending: once(() => campaignSending(storeId)),
    popups: rows<PopupCampaign>(() => db.from("popup_campaigns").select("*").eq("store_id", storeId)),
    google: rows<{ status: string }>(() => db.from("google_merchant_connections").select("status").eq("store_id", storeId)),
    googleShops: rows<{ storefront_id: string; data_source: string | null }>(() => db.from("google_merchant_storefronts").select("*").eq("store_id", storeId)),
    listings: once(() => googleListings(storeId, false)),
  };
}
export type LaunchFacts = ReturnType<typeof launchFacts>;

/** Where one product stands with each way of promoting it. */
export async function launchSteps(facts: LaunchFacts, product: Pick<CatalogProduct, "id" | "kind">, front: StorefrontRecord | null): Promise<LaunchStep[]> {
  const id = product.id, param = encodeURIComponent(id);
  const apps = await facts.apps(), has = (app: AppKey) => apps.includes(app);
  return Promise.all([
    safely("link", async () => {
      const link = (await facts.links()).find((entry) => entry.product_id === id);
      const address = link ? (await facts.addresses()).address(link) : null;
      return link
        ? { key: "link", status: "done", text: `${link.clicks.toLocaleString("en-US")} click${link.clicks === 1 ? "" : "s"} so far.`, ...(address ? { copy: address } : {}), action: { label: "Make another", href: `/admin/links?product=${param}` } }
        : { key: "link", status: "todo", text: "A link people can read off a video and type. It counts clicks and sales.", action: { label: "Create a link", href: `/admin/links?product=${param}` } };
    }),
    safely("pin", async () => {
      if (!has("pinterest")) return { key: "pin", status: "fix", text: "Turn this product into a Pin that links back to it.", install: "pinterest" };
      const [[connection], all] = await Promise.all([facts.pinterest(), facts.pins()]);
      const pins = all.filter((pin) => pin.product_id === id);
      const open = { label: "Create a Pin", href: `/admin/pinterest?tab=pins&product=${param}` };
      if (pins.some((pin) => pin.status === "published")) return { key: "pin", status: "done", text: "Pinned.", action: { ...open, label: "Make another" } };
      if (connection?.status !== "connected") return { key: "pin", status: "fix", text: connection ? "Pinterest needs connecting again." : "Connect your Pinterest account first.", action: { label: "Connect Pinterest", href: "/admin/pinterest?tab=settings" } };
      if (pins.some((pin) => pin.status === "scheduled" || pin.status === "publishing")) return { key: "pin", status: "todo", text: "A Pin is scheduled.", action: { label: "See your Pins", href: "/admin/pinterest?tab=pins" } };
      if (pins.some((pin) => pin.status === "draft" || pin.status === "failed")) return { key: "pin", status: "todo", text: "A Pin is waiting for you to publish it.", action: { label: "See your Pins", href: "/admin/pinterest?tab=pins" } };
      return { key: "pin", status: "todo", text: "Turn this product into a Pin that links back to it.", action: open };
    }),
    safely("email", async () => {
      const campaigns = (await facts.campaigns()).filter((campaign) => campaign.product_ids?.includes(id));
      const open = `/admin/campaigns?product=${param}`;
      if (campaigns.some((campaign) => campaign.status !== "draft")) return { key: "email", status: "done", text: "Sent to your subscribers.", action: { label: "Write another", href: open } };
      const [audience, sending] = await Promise.all([facts.audience(), facts.sending()]);
      const brand = front?.id ?? STANDALONE, people = brandCount(audience, brand);
      if (sending.live && !sending.ready.includes(brand)) return { key: "email", status: "fix", text: "Set up this shop's sending address first.", action: { label: "Set it up", href: "/admin/email-sender" } };
      if (!people) return { key: "email", status: "fix", text: "Nobody has signed up here yet. A sign-up pop-up is a good start.", action: { label: "See subscribers", href: "/admin/subscribers" } };
      return campaigns.length
        ? { key: "email", status: "todo", text: "A draft is waiting for you to send it.", action: { label: "Open the draft", href: open } }
        : { key: "email", status: "todo", text: `${people.toLocaleString("en-US")} ${people === 1 ? "person has" : "people have"} asked to hear from you.`, action: { label: "Write an email", href: open } };
    }),
    safely("popup", async () => {
      if (!front) return { key: "popup", status: "none", text: "Pop-ups show in storefronts. This product has a store of its own." };
      if (!has("popups")) return { key: "popup", status: "fix", text: "Show it to everyone who visits your storefront.", install: "popups" };
      const popups = (await facts.popups()).filter((popup) =>
        (!popup.storefront_ids?.length || popup.storefront_ids.includes(front.id)) && (popup.content?.productId === id || popup.content?.buttonTarget === `product:${id}`));
      const now = Date.now(), running = popups.some((popup) => popup.status === "live" && (!popup.starts_at || Date.parse(popup.starts_at) <= now) && (!popup.ends_at || Date.parse(popup.ends_at) > now));
      const open = `/admin/popups?product=${param}`;
      if (running) return { key: "popup", status: "done", text: "Showing in your storefront.", action: { label: "Open pop-ups", href: "/admin/popups" } };
      return popups.some((popup) => popup.status === "draft")
        ? { key: "popup", status: "todo", text: "A pop-up is saved but not live yet.", action: { label: "Finish it", href: open } }
        : { key: "popup", status: "todo", text: "Show it to everyone who visits your storefront.", action: { label: "Make a pop-up", href: open } };
    }),
    safely("bag", async () => {
      if (!front) return { key: "bag", status: "none", text: "Bag offers need a storefront. This product has a store of its own." };
      if (!has("order_bump")) return { key: "bag", status: "fix", text: "Offer it in the bag when shoppers buy something else.", install: "order_bump" };
      const live = front.site_published?.bagOffer?.productId, draft = front.site_draft?.bagOffer?.productId;
      const open = `/admin/site/${front.id}?step=products&offer=${param}`;
      if (live === id) return { key: "bag", status: "done", text: "Offered in the bag now.", action: { label: "Change it", href: `/admin/site/${front.id}?step=products` } };
      if (draft === id) return { key: "bag", status: "todo", text: "Picked, but shoppers see it once you publish the storefront.", action: { label: "Open the storefront", href: `/admin/site/${front.id}?step=publish` } };
      return { key: "bag", status: "todo", text: draft ? "Another product is offered in the bag now." : "Offer it in the bag when shoppers buy something else.", action: { label: draft ? "Offer this instead" : "Offer it in the bag", href: open } };
    }),
    safely("google", async () => {
      if (product.kind !== "physical") return { key: "google", status: "none", text: "Google Shopping lists products that ship, not downloads." };
      if (!has("google_merchant")) return { key: "google", status: "fix", text: "List it on Google for free.", install: "google_merchant" };
      const [[connection], shops, listings] = await Promise.all([facts.google(), facts.googleShops(), facts.listings()]);
      const row = listings.find((entry) => entry.id === id), details = { label: "Fill in the details", href: `/admin/google-merchant?tab=products&product=${param}` };
      if (row?.state === "hidden") return { key: "google", status: "fix", text: "This product is hidden from search engines.", action: { label: "Change it", href: `/admin/products/${param}#search` } };
      if (row?.problems.length) return { key: "google", status: "fix", text: `Google needs ${row.problems.length === 1 ? "one more thing" : `${row.problems.length} more things`}. ${row.problems[0].text}`, action: details };
      if (!front) return { key: "google", status: "todo", text: "Its details are ready. Add its product feed to Google Merchant Center.", action: { label: "Get the feed address", href: `/admin/google-merchant?shop=${param}` } };
      if (connection?.status !== "connected") return { key: "google", status: "fix", text: connection ? "Google needs connecting again." : "Its details are ready. Connect Google to list it.", action: { label: "Connect Google", href: `/admin/google-merchant?shop=${front.id}` } };
      if (!shops.find((shop) => shop.storefront_id === front.id)?.data_source) return { key: "google", status: "fix", text: "Its details are ready. Finish connecting this storefront to Google.", action: { label: "Finish setup", href: `/admin/google-merchant?shop=${front.id}` } };
      // In the feed isn't the same as approved: Google decides that, and its answer is on that page.
      return { key: "google", status: "done", text: "In the list Google reads every day.", action: { label: "See what Google says", href: "/admin/google-merchant" } };
    }),
  ] as Promise<LaunchStep>[]);
}

export async function launchStatus(storeId: string, productId: unknown): Promise<LaunchStatus> {
  if (typeof productId !== "string" || !productId || productId.length > 100) throw new HttpError(400, "Choose a product.");
  const product = await getCatalogProduct(productId, storeId);
  if (!product) throw new HttpError(404, "That product no longer exists.");
  const [front, ticks] = await Promise.all([product.storefront_id ? getStorefrontRecord(storeId, product.storefront_id) : null, loadTicks(storeId)]);
  const steps = await launchSteps(launchFacts(storeId), product, front), scope = front?.id ?? product.id;
  return {
    product: { id: product.id, name: product.name, storefrontId: product.storefront_id ?? null },
    storefront: front ? { id: front.id, name: (front.site_draft ?? front.site_published)?.name ?? "Your storefront" } : null,
    scope, state: shopState(product, front),
    steps: steps.map((step) => (step.status !== "done" && step.status !== "none" && ticks.state(scope, step.key) === "skipped" ? { ...step, skipped: true } : step)),
  };
}

/** Publishes a storefront exactly as it was last saved, with every check the studio's own button makes. */
export async function publishSavedStorefront(storeId: string, ownerId: string, storefrontId: unknown, acknowledged?: unknown, deliveryText: DeliveryAnswer = null) {
  const row = typeof storefrontId === "string" ? await getStorefrontRecord(storeId, storefrontId) : null;
  if (!row?.site_draft) throw new HttpError(404, "Choose one of your storefronts.");
  const correctText = await prepareCorrections(storeId, await confirmDelivery(deliveryText, () => storefrontDelivery(storeId, row.site_draft)));
  await confirmProfit(acknowledged, () => publishedGoalCheck(storeId, row.id, row.site_draft), () => uncostedInStorefront(storeId, row.id, row.site_draft));
  return { ...(await saveStoreSite(storeId, ownerId, { action: "publish", storefrontId: row.id, revision: row.revision, site: row.site_draft })), ...(await correctText()) };
}
