import "server-only";
import { z } from "zod";
import type { McpScope } from "../database.types";
import { HttpError } from "../http";
import { APPS } from "../apps";
import { installedApps, requireApp } from "../workspace-apps";
import { enforceScopedRateLimit } from "../rate-limit";
import { getStore, getCatalogProduct } from "../catalog";
import { featureEnabled, requireCatalogFeature, requireFeature } from "../platform-features";
import { resolveStorefront } from "../storefronts";
import { MAX_PRINTFUL_VARIANTS, sizesLeftOut } from "../printful-shared";
import { TREND_REGIONS, TREND_TYPES } from "../pinterest-shared";
import { importPrintfulArtwork, assistantMockupResult, mockupInput } from "./printful";

export type MerchantTool = <S extends z.ZodRawShape>(
  scope: McpScope,
  name: string,
  config: {
    title: string;
    description: string;
    input: S;
    annotations: object;
    meta?: Record<string, unknown>;
  },
  run: (args: z.infer<z.ZodObject<S>>) => Promise<object>,
) => void;

const read = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const lookup = { ...read, openWorldHint: true };
const draft = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const vendorDraft = { ...draft, openWorldHint: true };
const page = { offset: z.number().int().min(0).max(5000).default(0), limit: z.number().int().min(1).max(50).default(20) };
const task = z.string().min(1).max(24_000);
const externalId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

function paginate<T>(items: T[], offset: number, limit: number) {
  return { items: items.slice(offset, offset + limit), total: items.length, next: offset + limit < items.length ? offset + limit : null };
}

function printfulSecret() {
  const secret = process.env.PRINTFUL_SECRET_KEY?.trim();
  if (!secret) throw new HttpError(503, "Printful is not configured in this environment.");
  return secret;
}

export function registerMerchantTools(tool: MerchantTool, storeId: string) {
  const workspaceKey = `workspace:${storeId}`;
  tool("read", "list_workspace_apps", {
    title: "List installed apps", description: "List apps enabled in this workspace and where to manage them.", annotations: read, input: {},
  }, async () => ({ apps: (await installedApps(storeId)).map((key) => ({ key, name: APPS[key].name, setup: APPS[key].setup.href })) }));

  tool("read", "get_printful_overview", {
    title: "Printful overview", description: "See connection status, linked draft or live products, and recent fulfilment statuses without buyer identification.", annotations: read, input: {},
  }, async () => {
    await requireApp(storeId, "printful");
    const result = await (await import("../printful")).printfulOverview(storeId);
    return {
      configured: result.configured,
      connection: result.connection && { storeName: result.connection.storeName, status: result.connection.status, holdOrders: result.connection.holdOrders },
      products: result.products,
      orders: result.orders.map((order) => ({ id: order.id, createdAt: order.createdAt, status: order.status, fulfillment: order.fulfillment })),
    };
  });

  tool("research", "list_printful_catalog", {
    title: "Browse the Printful catalogue", description: "Find blank products available to ship to the US. Omit categoryId for all products or request categories to narrow the list.", annotations: lookup,
    input: { offset: page.offset, categoryId: externalId.optional(), categories: z.boolean().default(false) },
  }, async ({ offset, categoryId, categories }) => {
    await requireApp(storeId, "printful");
    const printful = await import("../printful");
    if (categories) return { categories: await printful.catalogCategories(storeId) };
    return printful.catalogPage(storeId, offset, categoryId);
  });

  tool("research", "get_printful_catalog_product", {
    title: "Get a Printful catalogue product", description: "Get variants, techniques, print positions and North American Printful catalogue prices in USD cents. A missing price is unavailable. Shipping, taxes and payment processing fees are excluded.", annotations: lookup,
    input: { catalogProductId: externalId },
  }, async ({ catalogProductId }) => {
    await requireApp(storeId, "printful");
    return (await import("../printful")).catalogProduct(storeId, catalogProductId);
  });

  tool("build", "start_printful_artwork_upload", {
    title: "Start a Printful artwork upload", description: "Get a signed upload URL for a local PNG or JPEG, up to 25 MB. PUT the image bytes to signedUrl with the returned Content-Type. Use the returned public url in start_printful_mockups after upload succeeds.", annotations: draft,
    input: { contentType: z.enum(["image/png", "image/jpeg"]) },
  }, async ({ contentType }) => {
    await requireApp(storeId, "printful");
    await enforceScopedRateLimit("printful-artwork", workspaceKey);
    return (await import("../printful")).artworkUpload(storeId, contentType);
  });

  tool("build", "import_printful_artwork", {
    title: "Import Printful artwork", description: "Import an approved PNG or JPEG from an HTTPS URL or an attached file. Artwork is stored at a public URL for Printful to render.", annotations: vendorDraft,
    input: { url: z.string().url().max(4096).optional(), file: z.object({ download_url: z.string().url().max(4096), file_id: z.string().optional() }).optional() },
    meta: { "openai/fileParams": ["file"] },
  }, async ({ url, file }) => {
    await requireApp(storeId, "printful");
    if ((!url && !file) || (url && file)) throw new HttpError(400, "Provide one artwork URL or attached file.");
    await enforceScopedRateLimit("printful-artwork", workspaceKey);
    return importPrintfulArtwork(storeId, url ?? file!.download_url);
  });

  tool("build", "start_printful_mockups", {
    title: "Queue Printful mockups", description: "Queue product previews and return a persistent task ID. Use uploaded artwork and choose one variant per colour, up to six. Width, height, top and left are inches. Use the matching area dimensions from get_printful_catalog_product. The queue handles supplier retries.", annotations: vendorDraft,
    input: mockupInput.shape,
  }, async (input) => {
    await requireApp(storeId, "printful");
    await enforceScopedRateLimit("printful-queue", workspaceKey);
    return (await import("./printful-jobs")).enqueuePrintfulMockups(storeId, input);
  });

  tool("build", "get_printful_mockups", {
    title: "Check Printful mockup progress", description: "Pass the task ID to read queued, processing, completed or failed status. Respect poll_after_seconds. The server retries supplier throttling automatically, so keep using the same task ID.", annotations: lookup, input: { task },
  }, async ({ task }) => {
    await requireApp(storeId, "printful");
    return assistantMockupResult(storeId, printfulSecret(), task);
  });

  tool("build", "create_printful_product_draft", {
    title: "Create a print-on-demand draft", description: "Create a draft with Printful artwork and generated mockups. Include every size Printful offers in each colour you sell, not only the variants used for mockups, and set each one’s retail price in US cents. If sizes are missing the tool lists them instead of saving; set limitedSizes only when the merchant asked for fewer sizes. Provide storefrontId for a branded storefront, or omit for a standalone product. Does not publish or place orders.", annotations: vendorDraft,
    input: {
      task, name: z.string().trim().min(1).max(120), slug: z.string().max(50).optional(),
      tagline: z.string().max(200).optional(), storefrontId: z.string().uuid().optional(),
      variants: z.array(z.object({ id: externalId, price: z.number().int().min(50).max(99_999_999) })).min(1).max(MAX_PRINTFUL_VARIANTS),
      limitedSizes: z.boolean().default(false).describe("True only when the merchant asked to sell fewer sizes than Printful offers."),
    },
  }, async ({ task, storefrontId, variants, limitedSizes, ...draft }) => {
    await requireApp(storeId, "printful");
    if (storefrontId) {
      await requireFeature("storefronts");
      await resolveStorefront(storeId, storefrontId, true);
    }
    if (new Set(variants.map(({ id }) => id)).size !== variants.length)
      throw new HttpError(400, "Choose each variant only once.");
    await enforceScopedRateLimit("printful-drafts", workspaceKey);
    const job = await assistantMockupResult(storeId, printfulSecret(), task);
    if (job.status === "failed") throw new HttpError(400, job.problem ?? "The mockup job failed. Start a new job.", "error" in job ? job.error ?? undefined : undefined);
    if (!job.mockups.length) throw new HttpError(409, "Wait for Printful to finish the mockups before creating the draft.", {
      error_code: "PRINTFUL_MOCKUP_PENDING", retryable: true,
      retry_after_seconds: "poll_after_seconds" in job ? job.poll_after_seconds : 10,
    });
    const { catalogProductId, technique, placements, mockups } = job;
    const printful = await import("../printful");
    if (!limitedSizes) {
      const missing = sizesLeftOut(await printful.catalogProduct(storeId, catalogProductId), technique, variants.map(({ id }) => id));
      if (missing.length) throw new HttpError(400, `Nothing was saved: these sizes are missing. ${missing.slice(0, 60).map((v) => `${v.name} (variant ${v.id})`).join(", ")}. Add them with a price each, or set limitedSizes to true if the merchant asked for fewer sizes.`, {
        error_code: "PRINTFUL_SIZES_MISSING", retryable: false,
      });
    }
    const result = await printful.createPrintfulProduct(storeId, {
      ...draft, storefrontId, variants, catalogProductId, technique, placements, mockups,
    });
    return { ...result, status: "draft", editorPath: `/admin/products/${result.productId}` };
  });

  tool("research", "search_pinterest_trends", {
    title: "Search Pinterest Trends", description: "Get search trends for a region and optional keywords. Requires a connected Pinterest app.", annotations: lookup,
    input: { region: z.enum(TREND_REGIONS).default("US"), type: z.enum(TREND_TYPES).default("growing"), keywords: z.array(z.string().trim().min(2).max(60)).max(10).optional(), limit: page.limit },
  }, async (input) => {
    await requireApp(storeId, "pinterest");
    await enforceScopedRateLimit("pinterest-research", workspaceKey);
    return (await import("../pinterest")).keywordTrends(storeId, input);
  });

  tool("research", "save_pinterest_trend_idea", {
    title: "Save a Pinterest trend idea", description: "Save a Pinterest keyword as an idea on the workspace research board.", annotations: draft,
    input: { keyword: z.string().trim().min(2).max(120), region: z.enum(TREND_REGIONS).default("US"), kind: z.enum(TREND_TYPES).optional() },
  }, async (input) => {
    await requireApp(storeId, "pinterest");
    return { idea: await (await import("../pinterest")).saveTrendIdea(storeId, input) };
  });

  tool("read", "check_pinterest_catalog_feed", {
    title: "Check a Pinterest product feed", description: "Report availability, missing photos or prices, and other catalogue issues. Choose a storefront or a standalone physical product.", annotations: read,
    input: { storefrontId: z.string().uuid().optional(), productId: z.string().uuid().optional() },
  }, async (input) => {
    await requireApp(storeId, "pinterest");
    if (Boolean(input.storefrontId) === Boolean(input.productId))
      throw new HttpError(400, "Choose exactly one storefront or standalone product.");
    if (input.storefrontId) await requireFeature("storefronts");
    return (await import("../pinterest")).feedDiagnostics(storeId, input);
  });

  tool("read", "list_pinterest_pins", {
    title: "List Pinterest Pins", description: "List drafts and publication states, with no tracking identifiers or connection secrets.", annotations: lookup, input: page,
  }, async ({ offset, limit }) => {
    await requireApp(storeId, "pinterest");
    const result = await (await import("../pinterest")).pinterestOverview(storeId);
    return paginate(result.pins, offset, limit);
  });

  tool("build", "list_pinterest_pin_options", {
    title: "Find Pin products, images and boards", description: "List your published products and eligible images, or list Pinterest boards for a draft.", annotations: lookup,
    input: { source: z.enum(["products", "boards"]), ...page },
  }, async ({ source, offset, limit }) => {
    await requireApp(storeId, "pinterest");
    const pinterest = await import("../pinterest");
    return source === "boards"
      ? paginate(await pinterest.listBoards(storeId), offset, limit)
      : paginate(await pinterest.pinnableProducts(storeId), offset, limit);
  });

  tool("build", "create_pinterest_pin_draft", {
    title: "Create a Pinterest Pin draft", description: "Save a Pin draft from one published product and one of its eligible images. The merchant reviews and schedules or publishes it in Pinterest settings.", annotations: draft,
    input: {
      productId: z.string().uuid(), imageUrl: z.string().url().max(2048), title: z.string().max(100).optional(),
      description: z.string().max(800).optional(), altText: z.string().max(500).optional(),
      boardId: z.string().max(40).optional(), campaign: z.string().max(60).optional(),
    },
  }, async (input) => {
    await requireApp(storeId, "pinterest");
    const product = await getCatalogProduct(input.productId, storeId);
    if (!product) throw new HttpError(404, "Product not found.");
    await requireCatalogFeature(product.storefront_id);
    const ownerId = (await getStore(storeId)).owner_user_id;
    if (!ownerId) throw new HttpError(409, "This workspace needs an owner.");
    const pin = await (await import("../pinterest")).createPinDraft(storeId, ownerId, input);
    return { id: pin.id, title: pin.title, status: "draft", editorPath: "/admin/pinterest" };
  });

  tool("read", "list_ads_tracking", {
    title: "Inspect channels", description: "See what each store is connected to: Google Merchant, Pinterest, Search Console, TikTok pixel and Meta pixel, with its status and next step. A state of attention means it worked and needs another look, for example after the store moved to a new domain. Returns no pixel IDs, codes or credentials. The merchant connects channels in the dashboard, under Channels.", annotations: read,
    input: { q: z.string().trim().max(80).optional(), page: z.number().int().min(1).max(500).default(1) },
  }, async ({ q, page }) => {
    const { rows, channels, alerts, counts, total, page: at, pages } = await (await import("../ads-tracking")).adsTrackingPage(storeId, {
      tab: "all", q: q ?? "", platform: "all", setup: "all", pub: "all", page, size: 25,
    });
    return {
      channels, alerts, counts, total, page: at, pages,
      rows: rows.map(({ id, name, kind, published, url, channels: cells }) => ({
        id, name, kind, published, url,
        channels: Object.fromEntries(Object.entries(cells).map(([key, cell]) => [key, { state: cell.state, label: cell.label, ...(cell.next ? { next: cell.next } : {}) }])),
      })),
    };
  });

  tool("read", "list_product_margins", {
    title: "Inspect product margins", description: "List active variants with costs, profit and margin before advertising. Amounts are in minor currency units.", annotations: read,
    input: { productId: z.string().uuid().optional(), ...page },
  }, async ({ productId, offset, limit }) => {
    if (productId) {
      const product = await getCatalogProduct(productId, storeId);
      if (!product) throw new HttpError(404, "Product not found.");
      await requireCatalogFeature(product.storefront_id);
    }
    const { listMarginRows, summarize } = await import("../margins");
    const rows = (await listMarginRows(Date.now(), storeId, { includeStorefronts: await featureEnabled("storefronts") }))
      .filter((row) => !productId || row.productId === productId);
    return { ...paginate(rows, offset, limit), summary: summarize(rows) };
  });

  tool("read", "get_sales_tax_report", {
    title: "Read the sales tax report", description: "Read totals by month and buyer location for an inclusive date range. Amounts are in minor currency units. This reports recorded sales and does not file taxes.", annotations: read,
    input: { from: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), to: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), ...page },
  }, async ({ from, to, offset, limit }) => {
    const month = (value: string) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5));
    if (from > to || month(to) - month(from) > 23)
      throw new HttpError(400, "Choose an inclusive date range of up to 24 months.");
    return paginate(await (await import("../tax-report")).taxReport(storeId, from, to), offset, limit);
  });

  tool("read", "get_sales_by_source", {
    title: "Report sales by source", description: "Get aggregate sales attribution for a recent period, including ads, affiliates, campaigns and other recorded sources.", annotations: read,
    input: { range: z.enum(["7d", "30d", "90d", "12m"]).default("30d"), kind: z.enum(["all", "digital", "physical"]).default("all") },
  }, async (input) => {
    const { parseFilters } = await import("../analytics");
    const filters = parseFilters(input);
    const { currency, sources, truncated } = await (await import("../analytics-data")).loadAnalytics(filters, storeId);
    return { from: filters.from, to: filters.to, currency, sources, truncated };
  });

  tool("read", "get_visits_to_sales", {
    title: "Report visits to sales", description: "How many visits went on to look at a product, add it to the bag or press Buy now, start a checkout and pay, for a period and optionally one storefront, product or source, with the step that loses the most and what usually helps. Says so when there are too few visits to judge. Counts only: nothing about individual visitors. UK and EU visitors who haven't agreed to be counted are one plain number.", annotations: read,
    input: {
      range: z.enum(["7d", "30d", "90d", "12m"]).default("30d"),
      storefront_id: z.union([z.uuid(), z.literal("outside")]).optional().describe("One storefront, or 'outside' for pages outside any storefront."),
      product_id: z.string().max(80).optional(),
      source: z.string().max(20).optional().describe("A source key as get_sales_by_source returns it, such as tiktok, email or direct."),
    },
  }, async (input) => {
    const { parseFilters } = await import("../analytics");
    const { isVisitSource, helpFor } = await import("../visit-path");
    if (input.source && !isVisitSource(input.source)) return { error: "That source is only known at checkout, or isn't one PodStore records, so it has no visits. Use get_sales_by_source for its sales." };
    const filters = parseFilters({ range: input.range, store: input.storefront_id, product: input.product_id, source: input.source });
    const { total, verdict, notAsked, since, sources, places, products, unavailable } = await (await import("../analytics-data")).loadVisits(filters, storeId);
    if (unavailable) return { error: "Visits can't be loaded right now." };
    const single = filters.product !== "all";
    return {
      from: filters.from, to: filters.to, countedSince: since, total: single ? { ...total, visits: null } : total,
      biggestDrop: verdict, advice: verdict.kind === "steady" ? null : helpFor(verdict.kind === "few" ? "few" : verdict.step),
      ukEuArrivalsNotCounted: notAsked, sources, storefronts: places.map(({ key, ...row }) => ({ storefrontId: key === storeId ? "outside" : key, ...row })),
      products: products.map(({ key, viewed, added, checkouts, paid }) => ({ productId: key, viewed, added, checkouts, paid })), adminPath: "/admin/analytics",
    };
  });

  tool("read", "get_email_series", {
    title: "Report email series", description: "Each store's automatic email series (welcome, unfinished checkout, after purchase, win back): whether it is on, how many emails it has, what stops it going out, and its results: sent, clicked, orders and revenue within 7 days of a click, and unsubscribes. Amounts are in the currency's smallest unit. Totals only, nothing about individual subscribers. The merchant writes the emails and switches series on or off in the dashboard.", annotations: read,
    input: { storefront_id: z.union([z.uuid(), z.literal("outside")]).optional().describe("One storefront, or 'outside' for products outside any storefront.") },
  }, async ({ storefront_id }) => {
    const { appInstalled } = await import("../workspace-apps");
    if (!(await appInstalled(storeId, "email_automations"))) return { error: "The Email automations app isn't installed. The merchant can add it at /admin/apps." };
    const { followUps, seriesSummaries } = await import("../email-automations");
    const { OWN_SHOP, SERIES } = await import("../email-automations-shared");
    const wanted = storefront_id === "outside" ? OWN_SHOP : storefront_id, all = await followUps(storeId);
    const shops = Object.entries(all).filter(([id]) => !wanted || id === wanted);
    if (!shops.length) return { error: "That store isn't in this workspace." };
    const found = await seriesSummaries(storeId, shops.map(([id]) => (id === OWN_SHOP ? null : id)));
    return { stores: shops.map(([id, shop]) => ({
      storefrontId: id === OWN_SHOP ? "outside" : id, name: shop.name, canSend: shop.canSend, adminPath: `/admin/automations?shop=${id}`,
      series: found.get(id === OWN_SHOP ? null : id)!.map((s) => ({ name: SERIES[s.series].name, reaches: SERIES[s.series].who, on: s.enabled, written: s.saved, emails: s.delays.length, problem: s.problem, peoplePartwayThrough: s.active, ...(s.series === "win_back" ? { quietDays: s.quietDays } : {}), results: s.results })),
    })) };
  });

  tool("read", "get_sales_tax_status", {
    title: "Check sales tax setup", description: "Check Stripe Tax readiness and registrations without exposing the business address or changing tax settings.", annotations: lookup, input: {},
  }, async () => {
    const { connected, livemode, ready, missing, behavior, registrations, unavailable } = await (await import("../tax-setup")).taxOverview(storeId);
    return { connected, livemode, ready, missing, behavior, registrations, unavailable, adminPath: "/admin/tax" };
  });

  tool("read", "list_abandoned_checkouts", {
    title: "List abandoned checkouts", description: "Inspect up to 50 recent abandoned checkouts. Does not disclose recipient email addresses or recovery links.", annotations: read, input: {},
  }, async () => ({
    checkouts: (await (await import("../abandoned")).listAbandoned(50, storeId)).map((row) => ({
      id: row.id, product: row.product, quantity: row.quantity, amount: row.amount, currency: row.currency, expiredAt: row.expiredAt,
      canRecover: Boolean(row.recoveryUrl),
    })),
    adminPath: "/admin/orders",
  }));

  tool("read", "list_gift_card_balances", {
    title: "List gift card balances", description: "Read gift card status and balances with no redemption codes, names, or email addresses.", annotations: read, input: page,
  }, async ({ offset, limit }) => {
    await requireApp(storeId, "gift_cards");
    const rows = await (await import("../gift-cards")).listGiftCards(storeId);
    return paginate(rows.map(({ id, initial_amount, balance, currency, status, livemode }) =>
      ({ id, initialAmount: initial_amount, balance, currency, status, livemode })), offset, limit);
  });
}
