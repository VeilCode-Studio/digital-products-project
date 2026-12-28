import "server-only";
import { cache } from "react";
import { after } from "next/server";
import { billingConfig, workspaceBilling } from "./billing-access";
import { hasSellingAccess } from "./billing-plans";
import { getStore, listProducts } from "./catalog";
import { byUrgency, LAUNCH_TITLES, summarise, type ChecklistStep, type StepId, type StoreChecklist } from "./checklist-shared";
import { loadTicks } from "./checklist-ticks";
import { cjPidFromUrl } from "./cj";
import { readCjBalance, type CjConnectionRow } from "./cj-connections";
import { launchFacts, launchSteps } from "./launch";
import { accountStatus, currentStripeConnection, refreshConnection } from "./payment-connections";
import { isOverdue } from "./order-dates";
import { printfulVariantId } from "./printful-shared";
import { getDownloadAvailability } from "./product-files";
import { parseShippingSettings } from "./shipping-countries";
import { shopState } from "./shop-state";
import { STORE_ID } from "./store-config";
import { detailsComplete, parseStoreDetails } from "./store-details";
import { parseStorePage, storePageReadiness } from "./store-page";
import { parseStorePolicies, policyProblemText, PoliciesError } from "./store-policies";
import { listStorefronts } from "./storefronts";
import { getStripe } from "./stripe";
import { getSupabase } from "./supabase";
import { workspaceAccess } from "./workspace-access";
import type { CatalogProduct, ProductVariant, ShippingRate, Store } from "./catalog.types";
import type { Order } from "./database.types";
import type { StorefrontRecord } from "./storefront-record.types";

// One checklist per store: a storefront, or a product that sells on a page of its own. Each step is worked out
// here from the same data and rules the Publish button, checkout and the launch panel use. No screen keeps a
// second version: they all show what this returns (types and counting in lib/checklist-shared.ts).

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const BALANCE_AGE = 3600_000;
const MAX_FOCUS = 40;
const count = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const day = (value: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(value));
const read = async <T,>(query: PromiseLike<{ data: unknown; error: unknown }>, what: string): Promise<T[]> => {
  const { data, error } = await query;
  if (error) throw new Error(`Could not load ${what} for the checklist`);
  return (data ?? []) as T[];
};

type OrderRow = Pick<Order, "id" | "product_id" | "created_at" | "kind" | "email_status" | "fulfillment_status" | "physical_snapshot" | "delay_notices" | "cart_snapshot">;
type Target = { id: string; front: StorefrontRecord | null; members: CatalogProduct[] };

/** Payments for the whole workspace. The platform's own shop may use its own account, checked with Stripe. */
let platformAccount: { ready: boolean; at: number } | null = null;
async function payments(storeId: string, verify: boolean): Promise<{ state: "ready" | "none" | "restricted" | "disconnected" | "unknown"; missing: number }> {
  const saved = await currentStripeConnection(storeId);
  if (saved) {
    const connection = verify ? await refreshConnection(saved) : saved;
    const ready = connection.status === "connected" && connection.charges_enabled && connection.payouts_enabled;
    return { state: ready ? "ready" : connection.status === "disconnected" ? "disconnected" : "restricted", missing: connection.requirements?.length ?? 0 };
  }
  if (storeId !== STORE_ID) return { state: "none", missing: 0 };
  if (!platformAccount || Date.now() - platformAccount.at > 600_000) {
    try { platformAccount = { ready: accountStatus(await getStripe().accounts.retrieve(null)).status === "connected", at: Date.now() }; }
    catch { return { state: "unknown", missing: 0 }; }
  }
  return { state: platformAccount.ready ? "ready" : "restricted", missing: 0 };
}

async function load(storeId: string, verify: boolean) {
  const db = getSupabase(), facts = launchFacts(storeId);
  // Asked for now, so they are in by the time the steps need them. A failure shows on its own step.
  for (const early of [facts.apps, facts.links, facts.audience, facts.sending]) early().catch(() => undefined);
  const [store, products, storefronts, variants, rates, pay, billing, ticks, cj, open, recent] = await Promise.all([
    getStore(storeId) as Promise<Store>,
    listProducts(false, undefined, storeId) as Promise<CatalogProduct[]>,
    listStorefronts(storeId),
    read<ProductVariant>(db.from("product_variants").select("*").eq("store_id", storeId).eq("active", true), "options"),
    read<ShippingRate>(db.from("shipping_rates").select("*").eq("store_id", storeId).eq("market", "US").eq("active", true), "delivery rates"),
    payments(storeId, verify),
    Promise.all([billingConfig(), workspaceBilling(storeId), workspaceAccess(storeId)]).then(([config, row, access]) => (config.enabled ? { row, access } : null)),
    loadTicks(storeId),
    storeId === STORE_ID ? [] : read<CjConnectionRow>(db.from("cj_connections").select("*").eq("store_id", storeId), "the CJ connection"),
    Promise.all([
      read<OrderRow>(db.from("orders").select("*").eq("store_id", storeId).in("fulfillment_status", ["needs_ordering", "ordered"]).order("created_at").limit(500), "orders"),
      read<OrderRow>(db.from("orders").select("*").eq("store_id", storeId).eq("email_status", "pending").order("created_at").limit(500), "orders"),
    ]).then((lists) => [...new Map(lists.flat().map((order) => [order.id, order])).values()]),
    // Enough to know which stores have sold, and whether a CJ order has shipped.
    read<OrderRow>(db.from("orders").select("*").eq("store_id", storeId).order("created_at", { ascending: false }).limit(500), "orders"),
  ]);
  const byProduct = new Map<string, ProductVariant[]>();
  for (const variant of variants) byProduct.set(variant.product_id, [...(byProduct.get(variant.product_id) ?? []), variant]);
  return { storeId, store, products, storefronts, byProduct, rates, pay, billing, ticks, cj: cj[0] ?? null, open, recent, facts };
}
type Data = Awaited<ReturnType<typeof load>>;

const isCj = (variant: Pick<ProductVariant, "supplier_url">) => !!cjPidFromUrl(variant.supplier_url);

/** What stops a product from being published, apart from the store's own details. */
async function productProblems(data: Data, product: CatalogProduct): Promise<string[]> {
  if (product.kind === "digital") {
    const problems: string[] = [];
    if (!product.name.trim() || !product.tagline.trim() || !product.description.trim()) problems.push("Add a name, short description and description.");
    if (!product.price_amount || product.price_amount <= 0) problems.push("Set a price.");
    const file = await getDownloadAvailability(product.storage_path);
    if (file === "unverified") problems.push("Its download could not be verified just now. Check the file in the product editor.");
    else if (file === "missing" || !product.download_filename) problems.push("Upload the PDF or ZIP your customer will receive.");
    return problems;
  }
  const variants = data.byProduct.get(product.id) ?? [], problems: string[] = [];
  try { problems.push(...storePageReadiness(parseStorePage(product.page, data.storeId, product.id), variants.some((v) => !!v.image_path))); }
  catch (error) { problems.push(error instanceof Error ? error.message : "Its page couldn't be read."); }
  if (!variants.some((v) => v.price_amount > 0)) problems.push("Add at least one option with a price.");
  if (!data.rates.some((rate) => rate.profile_id === product.shipping_profile_id)) problems.push("Choose a delivery option with a US rate.");
  return problems;
}

/** The details a product's policy pages and emails need, whether from its storefront or its own. */
function detailProblems(data: Data, target: Target): { problems: string[]; account: boolean } {
  const problems: string[] = [], { store } = data;
  if (!store.name.trim()) problems.push("Add your business name.");
  const physical = target.members.filter((p) => p.kind === "physical");
  const ownEmail = physical.length > 0 && physical.every((p) => !!(p.brand as { supportEmail?: string | null } | null)?.supportEmail);
  if (!EMAIL.test(store.support_email ?? "") && !ownEmail) problems.push("Add the email address customers can reach you on.");
  const account = problems.length > 0;
  if (!target.front && physical.length && !ownEmail) problems.push("Add a support email in the product's Brand tab.");
  if (physical.length && !(target.front && detailsComplete(parseStoreDetails(target.front.selling_details).policies))) {
    // Products from before store details existed carry complete details of their own.
    for (const product of physical) try { parseStorePolicies(product.policies); } catch (error) {
      problems.push(target.front ? "Add who sells, your returns and your processing time." : error instanceof PoliciesError ? policyProblemText(error) : "Complete the Policies tab.");
      break;
    }
  }
  return { problems, account };
}

function setupHref(data: Data, target: Target, step: StepId) { return `/admin/setup?store=${encodeURIComponent(target.id)}&step=${step}`; }

async function setupSteps(data: Data, target: Target, live: boolean): Promise<ChecklistStep[]> {
  const { front, members } = target, site = front ? front.site_draft ?? front.site_published : null, steps: ChecklistStep[] = [];
  const editor = (product: CatalogProduct) => `/admin/products/${encodeURIComponent(product.id)}`;

  const details = detailProblems(data, target);
  steps.push({
    id: "details", group: "setup", title: "Store details", status: details.problems.length ? "open" : "done",
    detail: details.problems[0] ?? "Your name, contact email and policies are saved.",
    problems: details.problems,
    action: details.account || target.id === "new" ? { label: "Add your details", href: "/admin/settings" }
      : front ? { label: details.problems.length ? "Add store details" : "Change store details", href: `/admin/site/${front.id}?step=details` }
      : members[0] ? { label: "Open the product", href: members[0].kind === "physical" ? `${editor(members[0])}#policies` : editor(members[0]) } : undefined,
  });

  // A single-product storefront sells its hero product only; a catalogue needs any one that is ready.
  const hero = site?.mode === "spotlight" ? members.find((p) => p.id === site.heroProductId) : undefined;
  const candidates = hero ? [hero] : [...members].sort((a, b) => Number(b.status === "published") - Number(a.status === "published"));
  let first: { product: CatalogProduct; problems: string[] } | null = null, ready: CatalogProduct | null = null;
  for (const product of candidates.slice(0, MAX_FOCUS)) {
    const problems = await productProblems(data, product);
    first ??= { product, problems };
    if (!problems.length) { ready = product; break; }
  }
  const add = front ? `/admin/site/${front.id}?step=products` : target.id === "new" ? setupHref(data, target, "product") : "/admin/products";
  steps.push(ready
    ? { id: "product", group: "setup", title: "First product", status: "done", detail: members.length === 1 ? `${ready.name} is ready to sell.` : `${ready.name} is ready to sell, out of ${count(members.length, "product")}.`, action: { label: "Open products", href: front ? add : editor(ready) } }
    : { id: "product", group: "setup", title: "First product", status: "open", blocking: live || undefined,
        detail: first ? `${first.product.name}: ${first.problems[0]}` : "Add something to sell.", problems: first?.problems,
        action: first ? { label: "Finish the product", href: editor(first.product) } : { label: "Add a product", href: add } });

  const { state, missing } = data.pay, payHref = setupHref(data, target, "payments");
  steps.push({
    id: "payments", group: "setup", title: "Payments", status: state === "ready" ? "done" : state === "unknown" ? "unknown" : "open",
    blocking: state === "restricted" || state === "disconnected" || (state === "none" && live) || undefined,
    detail: state === "ready" ? "Sales go straight to your Stripe account." : state === "none" ? "Connect Stripe to take payments."
      : state === "disconnected" ? "Stripe is disconnected, so customers can't pay." : state === "unknown" ? "Stripe couldn't be checked just now."
      : `Stripe needs ${missing ? count(missing, "more detail") : "a few more details"} before customers can pay.`,
    action: { label: state === "none" ? "Connect Stripe" : state === "ready" ? "See payments" : "Continue with Stripe", href: payHref },
  });

  if (data.billing) {
    const { row, access } = data.billing, paid = hasSellingAccess(row), wrongPlan = paid && !!front && row?.plan !== "grow";
    steps.push({
      id: "plan", group: "setup", title: "Your plan", status: paid && !wrongPlan ? "done" : "open", blocking: !access.allowed || (wrongPlan && live) || undefined,
      detail: wrongPlan ? "Storefronts need the Grow plan." : paid ? "Your plan is active."
        : access.allowed ? `Your free trial ${access.trialEnd ? `ends on ${day(access.trialEnd)}` : "is running"}. Choose a plan to keep selling after it.` : "Selling is paused until you choose a plan.",
      action: { label: paid && !wrongPlan ? "See your plan" : "Choose a plan", href: "/admin/billing" },
    });
  }

  const states = members.map((product) => shopState(product, front));
  const waiting = states.filter((value) => value === "storefront_update").length;
  const problems = !front || !site ? [] : [
    ...(site.mode === "spotlight" && !site.heroProductId ? ["Choose the product your store sells."] : []),
    ...(site.sections.some((section) => section.type === "products" && section.enabled) ? [] : ["Keep a products section visible on the homepage."]),
  ];
  const publishHref = front ? `/admin/site/${front.id}?step=publish` : members[0] ? members[0].kind === "physical" ? `${editor(members[0])}#publish` : editor(members[0]) : setupHref(data, target, "product");
  const was = front ? !!front.site_published : false;
  steps.push(live && !waiting
    ? { id: "publish", group: "setup", title: "Publish", status: "done", detail: front ? `${count(states.filter((value) => value === "live").length, "product")} on sale.` : "Shoppers can buy it now." }
    : live ? { id: "publish", group: "setup", title: "Publish", status: "open", detail: `${count(waiting, "product is", "products are")} hidden until you publish the storefront again.`, problems, action: { label: "Publish again", href: publishHref } }
    : { id: "publish", group: "setup", title: "Publish", status: "open", blocking: was || undefined, problems,
        detail: was ? "Your storefront is published, but nothing in it is on sale." : problems[0] ?? "Take a last look, then open to shoppers.", action: { label: front ? "Review and publish" : "Open the product", href: publishHref } });
  return steps;
}

/** The launch panel's steps for the product furthest along, so the panel opened on it says the same. */
async function saleSteps(data: Data, target: Target, live: boolean): Promise<{ productId: string | null; steps: ChecklistStep[] }> {
  const { front, members } = target, site = front ? front.site_published ?? front.site_draft : null;
  const order = [site?.heroProductId, ...(site?.featuredIds ?? [])];
  const rank = (id: string) => { const at = order.indexOf(id); return at < 0 ? order.length : at; };
  const open = members.filter((product) => !live || shopState(product, front) === "live").sort((a, b) => rank(a.id) - rank(b.id)).slice(0, MAX_FOCUS);
  if (!open.length) return { productId: null, steps: [] };
  const checked = await Promise.all((live ? open : open.slice(0, 1)).map(async (product) => ({ product, steps: await launchSteps(data.facts, product, front) })));
  const best = checked.reduce((top, entry) => (entry.steps.filter((step) => step.status === "done").length > top.steps.filter((step) => step.status === "done").length ? entry : top));
  return { productId: best.product.id, steps: best.steps.filter((step) => step.status !== "none" || step.failed).map((step): ChecklistStep => {
    const skipped = step.status !== "done" && data.ticks.state(target.id, step.key) === "skipped";
    return {
      id: step.key, group: "sale", title: LAUNCH_TITLES[step.key], detail: step.text, action: step.action, install: step.install, manual: step.status === "done" ? undefined : "skip",
      status: step.status === "done" ? "done" : skipped ? "skipped" : step.failed ? "unknown" : "open", waiting: !live || undefined,
    };
  }) };
}

/** Orders waiting, then what keeps a running store healthy. Each appears only where it applies. */
function runSteps(data: Data, target: Target, live: boolean, open: OrderRow[], past: OrderRow[]): ChecklistStep[] {
  const steps: ChecklistStep[] = [], physical = target.members.filter((p) => p.kind === "physical");
  const variants = physical.flatMap((p) => data.byProduct.get(p.id) ?? []), cj = variants.filter(isCj);
  const known = new Map([...data.byProduct.values()].flat().map((v) => [v.id, v]));
  const usesCj = (order: OrderRow) => (order.physical_snapshot?.items ?? []).some((item) => cjPidFromUrl(known.get(item.variantId)?.supplier_url ?? item.supplierUrl ?? null));

  const toPlace = open.filter((o) => o.kind === "physical" && (o.fulfillment_status ?? "needs_ordering") === "needs_ordering");
  const late = open.filter((o) => o.kind === "physical" && isOverdue(o)).length;
  if (toPlace.length || late || past.some((o) => o.kind === "physical")) steps.push(toPlace.length || late
    ? { id: "orders", group: "run", title: "Orders to send", status: "open", blocking: true, action: { label: "Open Fulfilment", href: "/admin/fulfillment" },
        detail: [toPlace.length ? `${count(toPlace.length, "order")} to place with your supplier.` : "", late ? `${count(late, "order")} past the ship-by date: send it or email a delay notice.` : ""].filter(Boolean).join(" ") }
    : { id: "orders", group: "run", title: "Orders to send", status: "done", detail: "Nothing is waiting." });
  const unsent = open.filter((o) => o.kind !== "physical" && o.email_status === "pending").length;
  if (unsent) steps.push({ id: "downloads", group: "run", title: "Downloads to send", status: "open", blocking: true, detail: `${count(unsent, "customer hasn't", "customers haven't")} been sent their download.`, action: { label: "Open orders", href: "/admin/orders" } });

  if (cj.length) {
    const cjWaiting = toPlace.filter(usesCj);
    // PodStore's own workspace orders from the platform's CJ account, which is on the platform list instead.
    if (data.storeId !== STORE_ID) {
      const skipped = !data.cj && data.ticks.state(target.id, "cj-account") === "skipped";
      const connect = { label: data.cj ? "Connect CJ again" : "Connect CJ", href: "/admin/connections" };
      steps.push(!data.cj ? { id: "cj-account", group: "run", title: "Your CJ account", status: skipped ? "skipped" : "open", manual: "skip", detail: "Connect it to order from here. Skip this if you place orders on CJ's website.", action: connect }
        : data.cj.status !== "connected" ? { id: "cj-account", group: "run", title: "Your CJ account", status: "open", blocking: cjWaiting.length > 0 || undefined, detail: "CJ stopped accepting your key, so orders can't be placed from here.", action: connect }
        : { id: "cj-account", group: "run", title: "Your CJ account", status: "done", detail: "Connected." });
      if (data.cj?.status === "connected") {
        const balance = data.cj.balance ?? null, usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
        const need = cjWaiting.reduce((sum, o) => sum + (o.physical_snapshot?.items ?? []).reduce((total, item) => { const v = known.get(item.variantId); return total + ((v?.unit_cost ?? 0) + (v?.supplier_shipping ?? 0)) * item.quantity; }, 0), 0);
        const short = balance !== null && (balance <= 0 || balance < need);
        steps.push({ id: "cj-wallet", group: "run", title: "CJ wallet", status: balance === null ? "unknown" : short ? "open" : "done", blocking: (short && cjWaiting.length > 0) || undefined,
          detail: balance === null ? "Your balance hasn't been read yet." : short ? need ? `You have ${usd(balance)} and the orders waiting need about ${usd(need)}.` : "It's empty. CJ takes the cost of each order from it." : `${usd(balance)} available.`,
          action: { label: "See your balance", href: "/admin/connections" } });
      }
    }
    // A product with one option needs no code to order the right thing.
    const missing = physical.reduce((sum, p) => { const own = (data.byProduct.get(p.id) ?? []).filter(isCj); return own.length > 1 ? sum + own.filter((v) => !v.supplier_sku?.trim()).length : sum; }, 0);
    steps.push(missing ? { id: "cj-sku", group: "run", title: "CJ option codes", status: "open", detail: `${count(missing, "option has", "options have")} no CJ code, so the right size or colour can't be ordered.`, action: { label: "Open products", href: "/admin/products" } }
      : { id: "cj-sku", group: "run", title: "CJ option codes", status: "done", detail: "Every option can be ordered from CJ." });
    const placed = past.filter((o) => o.kind === "physical" && usesCj(o) && ["ordered", "shipped", "delivered"].includes(o.fulfillment_status ?? ""));
    if (placed.length) steps.push(placed.some((o) => o.fulfillment_status !== "ordered")
      ? { id: "cj-first-order", group: "run", title: "First CJ order", status: "done", detail: "It shipped." }
      : { id: "cj-first-order", group: "run", title: "First CJ order", status: "open", detail: "Placed. Check in CJ that it was paid; this finishes when CJ ships it.", action: { label: "Open Fulfilment", href: "/admin/fulfillment" } });
  }

  if (variants.some((v) => v.supplier_url || printfulVariantId(v.supplier_sku))) {
    const alerts = variants.filter((v) => v.supplier_alert).length;
    steps.push(alerts ? { id: "supplier-alerts", group: "run", title: "Supplier changes", status: "open", detail: `${count(alerts, "option has", "options have")} a price, stock or matching alert. They stay on sale until you turn them off.`, action: { label: "Open Margins", href: "/admin/margins" } }
      : { id: "supplier-alerts", group: "run", title: "Supplier changes", status: "done", detail: "No price rises or low stock." });
  }
  if (variants.length) {
    const unknown = variants.filter((v) => v.unit_cost == null).length;
    steps.push(unknown ? { id: "costs", group: "run", title: "Product costs", status: "open", detail: `${count(unknown, "option has", "options have")} no cost, so your profit on ${unknown === 1 ? "it is" : "them is"} unknown.`, action: { label: "Open Margins", href: "/admin/margins" } }
      : { id: "costs", group: "run", title: "Product costs", status: "done", detail: "Your profit is known for every option." });
  }
  const tick = (id: StepId, title: string, detail: string) => steps.push({ id, group: "run", title, detail, manual: "tick", status: data.ticks.state(target.id, id) === "done" ? "done" : "open" });
  if (cj.length) {
    tick("certificates", "Safety certificates", "Selling electronics or cosmetics? Ask CJ for the supplier's certificates before you advertise. Tick this if you have them or don't need any.");
    tick("delivery-times", "Delivery times", "Check the delivery days on your product pages match what CJ's shipping really takes.");
  }
  if (physical.length && parseShippingSettings(data.store.shipping_settings).countries.GB) tick("uk-vat", "UK VAT", "You deliver to the UK. Goods up to £135 usually need UK VAT from the first sale; check with an accountant.");
  return steps;
}

async function build(storeId: string, verify: boolean): Promise<StoreChecklist[]> {
  const data = await load(storeId, verify);
  const byId = new Map(data.products.map((p) => [p.id, p])), fronts = new Set(data.storefronts.map((f) => f.id));
  const targets: Target[] = [
    ...data.storefronts.map((front): Target => ({ id: front.id, front, members: [...new Set([...(front.site_draft ?? front.site_published)?.productIds ?? [], ...front.site_published?.productIds ?? []])].flatMap((id) => { const p = byId.get(id); return p ? [p] : []; }) })),
    ...data.products.filter((p) => !p.storefront_id && !data.storefronts.some((f) => f.site_draft?.productIds.includes(p.id))).map((p): Target => ({ id: p.id, front: null, members: [p] })),
  ];
  if (!targets.length) targets.push({ id: "new", front: null, members: [] });
  const ids = new Set(targets.map((t) => t.id));
  const home = (order: OrderRow) => {
    const shop = order.cart_snapshot?.storefrontId ?? byId.get(order.product_id)?.storefront_id ?? order.product_id;
    return ids.has(shop) ? shop : "other";
  };

  const lists = await Promise.all(targets.map(async (target): Promise<StoreChecklist> => {
    const { front, members } = target, site = front ? front.site_draft ?? front.site_published : null;
    const live = members.some((product) => shopState(product, front) === "live") && (!front || !!front.site_published);
    const mine = data.open.filter((o) => home(o) === target.id), past = data.recent.filter((o) => home(o) === target.id);
    const [setup, sale] = await Promise.all([setupSteps(data, target, live), saleSteps(data, target, live)]);
    return {
      id: target.id, kind: target.id === "new" ? "new" : front ? "storefront" : members[0]?.kind === "digital" ? "page" : "single",
      name: target.id === "new" ? data.store.name || "Your store" : site?.name || members[0]?.name || "Untitled storefront",
      live, sold: past.length > 0, productId: sale.productId,
      href: front ? `/admin/site/${front.id}` : members[0] ? `/admin/products/${encodeURIComponent(members[0].id)}` : null,
      ...summarise([...setup, ...sale.steps, ...runSteps(data, target, live, mine, past)]),
    };
  }));
  // Orders of a store since removed still have to reach their customers.
  const lost = data.open.filter((o) => home(o) === "other");
  if (lost.length) {
    const steps = runSteps(data, { id: "other", front: null, members: [] }, false, lost, []);
    if (steps.length) lists.push({ id: "other", kind: "other", name: "Stores you removed", live: false, sold: true, productId: null, href: null, ...summarise(steps) });
  }

  // CJ is asked behind the page, so the list never waits for it.
  if (fronts.size + data.products.length && data.cj?.status === "connected" && Date.now() - Date.parse(data.cj.balance_at ?? "1970-01-01") > BALANCE_AGE) {
    try { after(() => readCjBalance(storeId).then(() => undefined, () => undefined)); } catch { /* Outside a request there is nothing to run it behind. */ }
  }
  return lists.sort(byUrgency);
}

/** Every store's checklist, the ones that need attention first. Read once per request. */
export const storeChecklists = cache((storeId: string) => build(storeId, false));

/** The same, asking Stripe again first: before a plan starts or setup is finished. */
export const verifiedChecklists = (storeId: string) => build(storeId, true);
