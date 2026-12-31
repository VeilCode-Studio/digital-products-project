import { addCjProduct, moveToStorefront } from "../storefront-add";
import {
  requireFeature,
  requireCatalogFeature,
  FeatureDisabledError,
} from "../platform-features";
import {
  featureForTool,
  type PlatformFeatureFlags,
} from "../platform-feature-definitions";
import { listStorefronts, resolveStorefront } from "../storefronts";
import { getStore } from "../catalog";
import {
  createStorefrontPreview,
  revokeStorefrontPreviews,
} from "../storefront-previews";
import "server-only";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { HttpError } from "../http";
import { assistantConfirm, DELIVERY_TEXT_CHOICE, PROFIT_ACCEPTED } from "./profit";
import { createStore } from "../manage-stores";
import {
  createResearch,
  createStoreFromResearch,
  listResearch,
  updateResearch,
} from "../research";
import { RESEARCH_KINDS, STAGES } from "../research.types";
import { searchMetaAds } from "../meta-ads";
import { cjDetail, searchCj } from "../cj";
import { withCjLookups } from "../cj-connections";
import { enforceScopedRateLimit } from "../rate-limit";
import { cjDetailsFromLink } from "../supplier-costs";
import { assistantDecideSuggestion, offerCjOptions, waitingForAssistant } from "../change-suggestions";
import { getCatalogProduct } from "../catalog";
import { THEMES } from "../store-themes";
import type { McpScope } from "../database.types";
import { logActivity } from "./activity";
import {
  getOrder,
  listCatalogue,
  listOrders,
  ORDER_FILTERS,
  researchBoard,
  storeOverview,
} from "./insights";
import { addStoreMedia, editableStore, saveGoogleDetails, saveStoreDraft } from "./stores";
import { googleListings } from "../google-listings";
import { searchGoogleCategories } from "../google-taxonomy";
import { AGE_GROUPS, GENDERS } from "../google-product";
import { assistantCampaigns, assistantSaveCampaign } from "./campaigns";
import { assistantPopups, assistantSavePopup } from "./popups";
import { assistantReviews } from "./reviews";
import { assistantSales, assistantSaveSale } from "./sales";
import { SALE_PARTS } from "../sales-shared";
import { POPUP_DECORATIONS, POPUP_DEVICES, POPUP_FREQUENCIES, POPUP_IMAGE_PLACEMENTS, POPUP_LAYOUTS, POPUP_OFFERS, POPUP_PAGES, POPUP_POSITIONS, POPUP_TEMPLATES, POPUP_THEMES, POPUP_TRIGGERS, POPUP_VISITORS } from "../popups-shared";
import {
  attachDigitalFile,
  createDigitalDraft,
  describeDigital,
  updateDigitalDraft,
} from "./digital";
import {
  appendUpload,
  decodeBase64,
  downloadFile,
  finishUpload,
  startUpload,
} from "./files";
import { STORE_ID } from "../store-config";
import type { Caller } from "./oauth";
import {
  assistantStorefront,
  assistantSaveSite,
  assistantSaveDetails,
  assistantCreateSite,
  assistantManageSite,
  assistantSiteImage,
  assistantSitePreview,
  assistantPublishProduct,
  generateSiteLook,
} from "./storefronts";
import { deleteStoreProduct } from "../manage-stores";
import { getEnv } from "../env";
import { publicSiteUrl } from "../site-domains";
import { linkAddresses, linkStats, listShortLinks } from "../short-links";
import widget from "./storefront-widget.generated.json";
import { storeChecklists } from "@/lib/checklist";
import { registerMerchantTools, type MerchantTool } from "./merchant-tools";

// The studio's MCP server (/api/mcp). One server for every assistant: Claude, ChatGPT, Codex and
// Claude Code see the same tools. Each connection only gets the tools its scopes allow, and every call
// is logged. Built fresh per request (stateless), so it scales like any other route.

const INSTRUCTIONS = `This workspace sells digital products (guides and templates) and physical products, each with its own product page. Use the page URLs returned by the tools: independent workspaces have a /shops/<store-id> namespace. Your connection grants access only to this workspace.

Use these tools to report on the store, research products, and build drafts:
- Use list_workspace_apps to see which integrations the merchant has installed. For Printful, choose a catalogue product, import artwork, start and check mockups, then create a draft product. For Pinterest, research trends or prepare a Pin draft. Supplier orders and publishing Pins require the merchant in the dashboard.
- Printful mockup placement width, height, top and left use inches. Read the print area dimensions from get_printful_catalog_product before calling start_printful_mockups. Mockups need one variant per colour, but the product itself should include every size in those colours. Only add shipping promotions with the merchant's approval.
- What to do next: get_store_checklist shows what each store still needs and what stops orders or payments. Use it before telling a merchant a store is ready.
- Performance and orders: get_store_overview, list_orders, get_order. Lists leave out customer names and addresses; get_order shows them for one order.
- Research: search_meta_ads (UK/EU only — for US ads use another Meta Ad Library source and save what you find), search_cj_products and get_cj_product_costs for supplier costs, then save_research_idea. Before building a product from CJ, call get_cj_product_options and give it every size and colour the merchant sells, each with its own CJ SKU; never save a CJ product as one unconfirmed option. Research done anywhere (web, TikTok, Amazon, other tools) belongs on the board too: save it with save_research_idea and keep it current with update_research_idea.
- Building: create_store (optionally from a research idea), get_store, edit the document, save_store_draft. Add images with import_file (a link, an uploaded file, or pieces via start_file_upload/upload_file_part). Digital products: create_digital_product_draft, update_digital_product_draft, and import_file for the cover and the PDF/ZIP.
- Google and Pinterest listings: list_google_details shows what each product is missing and what PodStore can already read from it; search_google_categories finds a category; suggest_google_details fills them in for many products. Use only what the product or its supplier states, and ask the merchant who it's for when nothing says so.
- Sales: list_sales, then save_sale_draft. One sale is one offer, code and end date behind a pop-up, countdown, announcement bar, email and short link in one storefront. Use it whenever a merchant wants a promotion, instead of making those parts one by one. It returns the profit left on each product: report any loss or unknown cost. Drafts only: the merchant starts and stops a sale, and sends its email, in the dashboard.
- Buyers' reviews: list_reviews shows the ones a store may use in its blocks, pop-ups and emails. Place them by id; never type, reword, translate or invent one.
- Pop-up campaigns (if the Pop-up campaigns app is installed): list_popups, then save_popup_draft from a template (Black Friday, Christmas, sign-up offer, exit offer, flash sale, new arrivals, free shipping, announcement) with dates, storefronts, a discount code and display rules. Drafts only: the owner goes live from the admin.
- Email campaigns: list_email_campaigns (with digital/physical list and brand sizes), save_email_campaign_draft (subject, body, lists, brands, optional button, up to 3 published products to showcase). Drafts only: the owner sends from the admin.
- Email series (if the Email automations app is installed): get_email_series shows each store's welcome, unfinished checkout, after purchase and win back emails, whether they are on, and what they brought in. The merchant writes them and switches them on in the dashboard.

Storefront Studio supports MULTIPLE branded storefronts per workspace. Start with list_storefronts and pass storefront_id on reads, edits, previews and publishing; never overwrite another brand. Use add_cj_product_to_storefront for a product from CJ and create_storefront_product for any other catalog item; create_store is only for standalone product stores, and move_store_to_storefront brings a draft one into a storefront. site.productIds is the complete membership list; featuredIds is only homepage curation, never the shop catalog. Categories must select from productIds. create_storefront_preview_link returns an external, login-free draft URL. get_storefront reads the Spotlight/Catalog design, its revision and its store details (seller, returns, processing, delivery), which save_storefront_details sets once for every product. create_storefront_draft starts a brand site; save_storefront_draft edits colors, fonts, layout, homepage, products, collections, pages and navigation. generate_storefront_look composes a custom look. Add logos/photos with import_storefront_image (or start_storefront_image_upload, upload_file_part, import_storefront_image for larger files). Call preview_storefront to show the design inside assistants supporting MCP Apps; other clients receive a text result.

Live products: you can suggest changes to one with save_store_draft or suggest_cj_options. The live product stays the same until the suggestion is approved, so say it is waiting, never that it is done. The merchant approves it in the admin. Only with the manage grant can you approve or decline one yourself, with list_product_suggestions and decide_product_suggestion: show the merchant what changes first, and decide a product only when they ask for that product. Never approve your own suggestion unasked. Read the product again before suggesting, and do not change prices unless asked.

Permissions: read inspects, research saves ideas, build changes drafts and suggests changes to live products. Publishing, approval and deletion tools exist ONLY with the owner's separate manage grant. Under manage, publish_product and publish_storefront run the same readiness checks as the admin. unpublish_storefront, delete_storefront and delete_product_store require the exact current name and revision. Deletion is destructive: explain what will be removed and only run it when the user requests that specific deletion. Never imply a saved draft is published. Refunds, financial transactions and account settings are unavailable. Amounts are in cents (USD unless stated). A healthy dropshipping margin is 30%+ before ad spend.`;

type Result = {
  content: { type: "text"; text: string }[];
  structuredContent?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
  isError?: boolean;
};
const ok = (data: object): Result => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  structuredContent: data as Record<string, unknown>,
});
const failure = (message: string, error?: HttpError): Result => ({
  content: [{ type: "text", text: message }],
  ...(error ? { structuredContent: {
    error_code: error.details?.error_code ?? (
      error.status === 429 ? "RATE_LIMITED" : error.status >= 500 ? "UPSTREAM_ERROR" :
      error.status === 409 ? "CONFLICT" : error.status === 404 ? "NOT_FOUND" :
      error.status === 403 ? "FORBIDDEN" : "INVALID_INPUT"),
    message,
    retryable: error.details?.retryable ?? (error.status === 429 || error.status >= 500),
    ...(typeof error.details?.retry_after_seconds === "number"
      ? { retry_after_seconds: error.details.retry_after_seconds } : {}),
  } } : {}),
  isError: true,
});

/** A buyer's review by id, shortened by sentence number if at all. start, end and mark are only for sending back what a draft already holds. */
const REVIEW_INPUT = z.object({ id: z.string(), from_sentence: z.number().int().min(1).optional(), to_sentence: z.number().int().min(1).optional(), start: z.number().int().optional(), end: z.number().int().optional(), mark: z.string().max(20).optional() });

const read = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: false,
} as const;
const lookup = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: true,
} as const;
const write = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: false,
} as const;

const cents = z.number().int().min(0).max(10_000_000);
const adSchema = z.object({
  url: z.string().describe("Link to the ad (Meta Ad Library, TikTok, etc.)"),
  page: z.string().optional().describe("Advertiser or page name"),
  startedAt: z
    .string()
    .optional()
    .describe("Date the ad started running, YYYY-MM-DD"),
  note: z
    .string()
    .optional()
    .describe("Why it matters: versions running, engagement, angle"),
});
const supplierSchema = z.object({
  name: z.string().describe("Product name at the supplier"),
  url: z.string().optional(),
  id: z.string().optional(),
  source: z.enum(["cj", "manual"]).optional(),
  cost: cents.describe("Product cost in cents"),
  shipping: cents.optional().describe("Shipping to the US in cents"),
  shippingName: z.string().optional(),
  days: z.string().optional().describe("Delivery time, e.g. 7-12 days"),
});
const fileSchema = z
  .object({ download_url: z.string(), file_id: z.string().optional() })
  .describe("A file the user attached (ChatGPT passes these automatically)");

function summarise(args: Record<string, unknown>) {
  const pick = [
    "query",
    "reference",
    "title",
    "name",
    "id",
    "product_id",
    "purpose",
    "stage",
    "confirm_name",
  ]
    .map((key) => args[key])
    .find((value) => typeof value === "string");
  return typeof pick === "string" ? pick : "";
}

export function buildMcpServer(
  caller: Caller,
  featureFlags?: PlatformFeatureFlags,
) {
  const storeId = caller.connection.store_id;
  const server = new McpServer(
    { name: "podstore", title: "PodStore", version: "1.1.0" },
    { instructions: INSTRUCTIONS },
  );
  const allowed = new Set<McpScope>(caller.scopes);
  const previewUri = "ui://veilcode/storefront-preview-v1.html";
  if (allowed.has("read") && featureFlags?.storefronts !== false)
    server.registerResource(
      "storefront-preview",
      previewUri,
      {
        mimeType: "text/html;profile=mcp-app",
        description:
          "Private storefront preview inside a compatible assistant.",
      },
      async () => {
        await requireFeature("storefronts");
        return {
          contents: [
            {
              uri: previewUri,
              mimeType: "text/html;profile=mcp-app",
              text: widget.html,
              _meta: {
                ui: {
                  prefersBorder: true,
                  csp: {
                    resourceDomains: [
                      new URL(getEnv().SUPABASE_URL).origin,
                      new URL(getEnv().APP_URL).origin,
                    ],
                    connectDomains: [],
                    frameDomains: [],
                  },
                },
                "openai/widgetDescription":
                  "Browse a private PodStore storefront draft, its categories, pages and products. Checkout is disabled.",
              },
            },
          ],
        };
      },
    );

  const tool: MerchantTool = function <S extends z.ZodRawShape>(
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
  ) {
    if (
      !allowed.has(scope) ||
      (featureForTool(name) && featureFlags?.[featureForTool(name)!] === false)
    )
      return;
    server.registerTool(
      name,
      {
        title: config.title,
        description: config.description,
        inputSchema: config.input,
        annotations: config.annotations,
        ...(config.meta ? { _meta: config.meta } : {}),
      },
      (async (args: z.infer<z.ZodObject<S>>) => {
        try {
          await requireFeature("assistants");
          await (await import('../workspace-access')).requireWorkspaceAccess(storeId);
          const feature = featureForTool(name);
          if (feature) await requireFeature(feature);
          const target =
            (args as Record<string, unknown>).product_id ??
            (args as Record<string, unknown>).id;
          if (typeof target === "string") {
            const product = await getCatalogProduct(target, storeId);
            await requireCatalogFeature(product?.storefront_id);
          }
          if (
            storeId !== STORE_ID && name === "search_meta_ads"
          )
            throw new HttpError(
              503,
              "Meta ad search is not configured for this workspace. Save research manually.",
            );
          // CJ is read with PodStore's key, so each workspace gets a fair share of it.
          if (["search_cj_products", "get_cj_product_costs"].includes(name))
            await enforceScopedRateLimit("supplier-lookup", storeId);
          const data = await run(args);
          await logActivity(
            caller.connection.id,
            name,
            summarise(args as Record<string, unknown>),
            true,
          );
          if (name === "preview_storefront") {
            const preview = data as Awaited<
              ReturnType<typeof assistantSitePreview>
            >;
            return {
              content: [
                {
                  type: "text",
                  text: `${preview.site.name}: ${preview.version} ${preview.site.mode} storefront, revision ${preview.revision}, ${preview.products.length} products. A visual preview is available in clients supporting MCP Apps. Checkout is disabled. Private image links last 10 minutes; refresh to renew.`,
                },
              ],
              structuredContent: {
                name: preview.site.name,
                mode: preview.site.mode,
                version: preview.version,
                revision: preview.revision,
                productCount: preview.products.length,
                editorUrl: preview.editorUrl,
              },
              _meta: { storefrontPreview: preview },
            };
          }
          return ok(data);
        } catch (error) {
          if (error instanceof FeatureDisabledError)
            return failure(error.message);
          const message =
            error instanceof HttpError
              ? error.message
              : "Something went wrong on the studio's side. Try again in a moment.";
          if (!(error instanceof HttpError))
            console.error("MCP tool failed", name);
          await logActivity(
            caller.connection.id,
            name,
            `${summarise(args as Record<string, unknown>)} — ${message}`,
            false,
          );
          return failure(message, error instanceof HttpError ? error : new HttpError(500, message, { error_code: "INTERNAL_ERROR" }));
        }
      }) as never,
    );
  };

  registerMerchantTools(tool, storeId);

  tool(
    "read",
    "get_store_checklist",
    {
      title: "Store checklist",
      annotations: read,
      description:
        "What each store still needs, from sign-up to first sale: store details, first product, payments, plan, publishing, ways to bring in shoppers, then orders and suppliers. The same list the merchant sees on Overview, in the setup guide and in the studio. Steps marked blocking stop orders or payments and come first. Read only: the merchant connects, publishes and ticks things in the admin.",
      input: { store_id: z.string().max(100).optional().describe("A storefront's or single-product store's id. Leave out for every store.") },
    },
    async ({ store_id }) => {
      const lists = (await storeChecklists(storeId)).filter((entry) => !store_id || entry.id === store_id);
      if (store_id && !lists.length) throw new HttpError(404, "No store has that id.");
      return { stores: lists.map((entry) => ({
        id: entry.id, name: entry.name, kind: entry.kind, live: entry.live, done: entry.done, total: entry.total, all_clear: entry.clear, next_step: entry.next?.title ?? null,
        steps: entry.steps.map(({ id, title, detail, status, blocking, waiting, problems, action }) => ({ id, title, detail, status, blocking: !!blocking, waits_for_publishing: !!waiting, problems, admin_url: action?.href })),
      })) };
    },
  );

  tool(
    "read",
    "list_short_links",
    {
      title: "Short links",
      annotations: read,
      description:
        "The merchant's short links: the full address to share, what each opens, its clicks and the sales credited to it. A link is only credited with visits and sales in the store it opens. Addresses use the store's own domain when one is connected. Read only: the merchant makes and pauses links in the admin.",
      input: {},
    },
    async () => {
      const links = await listShortLinks(storeId);
      const [stats, where] = await Promise.all([linkStats(links, storeId), linkAddresses(storeId)]);
      return { links: links.map((link) => ({
        address: where.address(link), opens: where.choiceFor(link).label, note: where.choiceFor(link).off ?? link.label, posted_on: link.source, paused: !link.active,
        clicks: link.clicks, orders: stats.get(link.slug)?.orders ?? 0, revenue: stats.get(link.slug)?.revenue ?? 0, currency: stats.get(link.slug)?.currency ?? null,
      })), admin_url: "/admin/links" };
    },
  );

  // ── Read ──────────────────────────────────────────────────────────────────────────────────
  tool(
    "read",
    "get_store_overview",
    {
      title: "Store performance",
      annotations: read,
      description:
        "Sales (gross, refunded, net per currency), orders in the last 7 days, what needs attention (orders to place with suppliers, waiting to ship, unsent download emails), best sellers, catalogue and research counts.",
      input: {
        days: z
          .number()
          .int()
          .min(1)
          .max(365)
          .optional()
          .describe("Period in days, default 30"),
      },
    },
    ({ days }) => storeOverview(days ?? 30, storeId),
  );

  tool(
    "read",
    "list_orders",
    {
      title: "List orders",
      annotations: read,
      description:
        "Recent orders without customer names, emails or addresses. Filter by status: needs_ordering (place with supplier), ordered (waiting to ship), shipped, delivered, cancelled, email_pending (digital download email not sent).",
      input: {
        status: z.enum(ORDER_FILTERS).optional(),
        kind: z.enum(["digital", "physical"]).optional(),
        days: z
          .number()
          .int()
          .min(1)
          .max(365)
          .optional()
          .describe("Default 30"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe("Default 25"),
      },
    },
    ({ status, kind, days, limit }) =>
      listOrders(
        { filter: status ?? "all", kind, days: days ?? 30, limit: limit ?? 25 },
        storeId,
      ),
  );

  tool(
    "read",
    "get_order",
    {
      title: "Order details",
      annotations: read,
      description:
        "One order in full, including the customer's name, email and shipping address, items, supplier and tracking. Use only when the owner asks about a specific order.",
      input: {
        reference: z
          .string()
          .describe(
            "Order reference from the confirmation email (8 characters)",
          ),
      },
    },
    ({ reference }) => getOrder(reference, storeId),
  );

  tool(
    "read",
    "list_products",
    {
      title: "List products",
      annotations: read,
      description:
        "Every digital product and physical store, with status (draft or published), price, and page URL.",
      input: { kind: z.enum(["digital", "physical"]).optional() },
    },
    ({ kind }) => listCatalogue(kind, storeId),
  );

  tool(
    "read",
    "get_store",
    {
      title: "Get a store",
      annotations: read,
      description:
        "A physical product store as an editable document (page sections, variants, shipping, policies), its media, and a guide to every field. Edit it and send it back with save_store_draft.",
      input: {
        product_id: z
          .string()
          .describe(
            "The store's product id, from list_products or create_store",
          ),
      },
    },
    ({ product_id }) => editableStore(product_id, storeId),
  );

  tool(
    "read",
    "get_digital_product",
    {
      title: "Get a digital product",
      annotations: read,
      description:
        "A digital product's details: description, what's included, price, and whether it has a cover and download file.",
      input: { product_id: z.string() },
    },
    async ({ product_id }) => {
      const product = /^[0-9a-f-]{36}$|^lead-to-kickoff$/i.test(product_id)
        ? await getCatalogProduct(product_id, storeId)
        : null;
      if (!product || product.kind !== "digital")
        throw new HttpError(404, "That digital product wasn't found.");
      return describeDigital(product);
    },
  );

  tool(
    "read",
    "list_research_ideas",
    {
      title: "Research board",
      annotations: read,
      description:
        "Product ideas on the research board, with stage, ad evidence, supplier costs, price, profit per sale and any store made from them.",
      input: { stage: z.enum(STAGES).optional() },
    },
    ({ stage }) => researchBoard(stage, storeId),
  );

  tool(
    "read",
    "get_research_idea",
    {
      title: "Research idea",
      annotations: read,
      description:
        "One research idea in full: notes, every saved ad, supplier details and numbers.",
      input: { id: z.string() },
    },
    async ({ id }) => {
      const idea = (await listResearch(storeId)).find(
        (entry) => entry.id === id,
      );
      if (!idea) throw new HttpError(404, "That research idea wasn't found.");
      return idea;
    },
  );

  // ── Research ──────────────────────────────────────────────────────────────────────────────
  tool(
    "research",
    "search_meta_ads",
    {
      title: "Search Meta ads (UK & EU)",
      annotations: lookup,
      description:
        "Active Meta ads delivered in the UK and EU matching a phrase, ranked by days running and number of versions (signs an ad is profitable). Without min_days Meta returns mostly ads started in the last day or two; use min_days 30 to find proven ads. `pages` > 1 means several pages run the same text, usually one seller's network. Meta's API can't return US product ads.",
      input: {
        query: z.string().min(2).max(100),
        min_days: z
          .union([z.literal(0), z.literal(7), z.literal(30), z.literal(60)])
          .optional()
          .describe("Only ads that started at least this many days ago."),
        media: z.enum(["ALL", "VIDEO", "IMAGE"]).optional(),
      },
    },
    ({ query, min_days, media }) =>
      searchMetaAds(query, { minDays: min_days, media }),
  );

  tool(
    "research",
    "search_cj_products",
    {
      title: "Search CJ Dropshipping",
      annotations: lookup,
      description:
        "Products in CJ Dropshipping's catalogue: lowest price and how many stores list each (a rough demand signal).",
      input: { query: z.string().min(2).max(100) },
    },
    async ({ query }) => ({ products: await withCjLookups(storeId, () => searchCj(query)) }),
  );

  tool(
    "research",
    "get_cj_product_costs",
    {
      title: "CJ costs and US shipping",
      annotations: lookup,
      description:
        "A CJ product's cheapest variant cost and cheapest shipping to the US, in cents, ready to save as a research idea's supplier.",
      input: { cj_product_id: z.string() },
    },
    async ({ cj_product_id }) => ({ supplier: await withCjLookups(storeId, () => cjDetail(cj_product_id)) }),
  );

  tool(
    "research",
    "get_cj_product_options",
    {
      title: "CJ sizes, colours and stock",
      annotations: lookup,
      description:
        "Every option CJ sells for a product page link, with its choices, CJ SKU, cost in US cents, weight, photo and stock. Use it before saving a CJ product: create one variant for each size and colour the merchant sells, with the same choices as options, the product link as supplier_url and that option's exact sku as supplier_sku. A null stock is unknown, not sold out.",
      input: { url: z.string().url().max(500) },
    },
    async ({ url }) => {
      await enforceScopedRateLimit("supplier-lookup", storeId);
      return { product: await withCjLookups(storeId, () => cjDetailsFromLink(url, false)) };
    },
  );

  tool(
    "research",
    "save_research_idea",
    {
      title: "Save a research idea",
      annotations: write,
      description:
        "Adds a product idea to the research board with the evidence found (ads, supplier, notes, target price). Use it for research done anywhere, so it's all in one place.",
      input: {
        title: z.string().min(1).max(120),
        kind: z
          .enum(RESEARCH_KINDS)
          .optional()
          .describe("physical (default) or digital"),
        notes: z.string().max(5000).optional(),
        image_url: z.string().optional(),
        target_price_cents: cents.optional(),
        supplier: supplierSchema.optional(),
        ads: z.array(adSchema).max(20).optional(),
        stage: z.enum(STAGES).optional(),
      },
    },
    async ({ target_price_cents, ads, ...rest }) => ({
      idea: await createResearch(
        {
          ...rest,
          ...(target_price_cents !== undefined
            ? { target_price: target_price_cents }
            : {}),
          ...(ads
            ? { ads: ads.map((ad) => ({ ...ad, source: "manual" })) }
            : {}),
        },
        storeId,
      ),
    }),
  );

  tool(
    "research",
    "update_research_idea",
    {
      title: "Update a research idea",
      annotations: write,
      description:
        "Changes an idea's stage, notes, numbers, supplier or ads. Fields you leave out stay as they are; ads and supplier replace the saved ones.",
      input: {
        id: z.string(),
        title: z.string().min(1).max(120).optional(),
        kind: z.enum(RESEARCH_KINDS).optional(),
        stage: z.enum(STAGES).optional(),
        notes: z.string().max(5000).optional(),
        image_url: z.string().nullable().optional(),
        target_price_cents: cents.nullable().optional(),
        supplier: supplierSchema.nullable().optional(),
        ads: z.array(adSchema).max(20).optional(),
      },
    },
    async ({ target_price_cents, ads, ...rest }) => ({
      idea: await updateResearch(
        {
          ...rest,
          ...(target_price_cents !== undefined
            ? { target_price: target_price_cents }
            : {}),
          ...(ads
            ? { ads: ads.map((ad) => ({ ...ad, source: "manual" })) }
            : {}),
        },
        storeId,
      ),
    }),
  );

  // ── Build (drafts only) ───────────────────────────────────────────────────────────────────
  tool(
    "build",
    "create_store",
    {
      title: "Create a draft store",
      annotations: write,
      description:
        "Creates a STANDALONE single-product store. For an item belonging to a brand storefront use create_storefront_product instead. Then use get_store and save_store_draft to build the page.",
      input: {
        slug: z
          .string()
          .describe(
            "Store URL: lowercase letters, numbers, hyphens (/s/<slug>)",
          ),
        research_idea_id: z.string().optional(),
        name: z
          .string()
          .max(120)
          .optional()
          .describe("Needed when not creating from a research idea"),
        theme: z.enum(THEMES).optional(),
        look: z
          .record(z.string(), z.unknown())
          .optional()
          .describe(
            "Optional custom colors/fonts look from generate_storefront_look; not limited to presets.",
          ),
      },
    },
    async ({ slug, research_idea_id, name, theme, look }) => {
      const { productId } = research_idea_id
        ? await createStoreFromResearch(
            { id: research_idea_id, slug, theme, look },
            storeId,
          )
        : await createStore({ name, slug, theme, look }, storeId).then(
            ({ id }) => ({ productId: id }),
          );
      return {
        productId,
        next: "Call get_store with this productId, fill in the page, variants, shipping and policies, then save_store_draft.",
      };
    },
  );

  tool(
    "build",
    "save_store_draft",
    {
      title: "Save a store, or suggest changes to a live one",
      annotations: write,
      description:
        "Saves a store document (from get_store, edited). Send the whole document with the revision you received. A draft store is saved. A LIVE store is not changed: the edit becomes a suggestion the merchant approves or declines in the admin, replacing any earlier one waiting for that product. With page.freeShipping set on a single-product store, it also returns the profit left at that amount. missingCosts lists options whose cost isn't known: ask the merchant what they pay, then save it as unit_cost and supplier_shipping.",
      input: {
        document: z
          .record(z.string(), z.unknown())
          .describe("The full document from get_store, edited. To change only the Google details: { id, google }"),
        note: z.string().max(500).optional().describe("For a live store: what you changed and why, in plain words for the merchant"),
      },
    },
    ({ document, note }) => saveStoreDraft(document, storeId, caller.connection.id, note),
  );

  tool(
    "read",
    "list_google_details",
    {
      title: "What Google still needs",
      annotations: read,
      description:
        "Each physical product's Google category, who it's for and age group, what Google is still missing in plain words, and the values PodStore can read from the product itself with the words it read them from. Read it before suggest_google_details.",
      input: { only_missing: z.boolean().optional().describe("Only products with something missing (default true)") },
    },
    async ({ only_missing }) => {
      const rows = (await googleListings(storeId)).filter((row) => only_missing === false || row.problems.length);
      return {
        products: rows.map((row) => ({
          product_id: row.id, name: row.name, store: row.shop, status: row.state, options: row.options, category: row.category, gender: row.gender, age_group: row.ageGroup,
          missing: row.problems.map((problem) => problem.text),
          ...(row.suggested ? { podstore_can_fill_in: { ...row.suggested.listing, because: row.suggested.lines.map((line) => `${line.what}: ${line.why}`) } } : {}),
        })),
      };
    },
  );

  tool(
    "read",
    "search_google_categories",
    {
      title: "Find a Google category",
      annotations: read,
      description: "Searches Google's product category list and returns ids and full paths for suggest_google_details.",
      input: { query: z.string().min(2).max(80) },
    },
    async ({ query }) => ({ categories: searchGoogleCategories(query) }),
  );

  tool(
    "build",
    "suggest_google_details",
    {
      title: "Fill in Google details",
      annotations: write,
      description:
        "Sets what Google and Pinterest are told about up to 30 products. Shoppers never see it. Drafts are saved; for live products each one waits for the merchant's approval. Only what the product or its supplier states: never guess who it's for. Fields left out stay as they are.",
      input: {
        products: z.array(z.object({
          product_id: z.string(),
          category: z.number().int().positive().optional().describe("Google category id from search_google_categories"),
          gender: z.enum(GENDERS).optional(), age_group: z.enum(AGE_GROUPS).optional(),
          color_option: z.string().max(30).optional().describe("The option that holds the colour, when it isn't the one named Color"),
          size_option: z.string().max(30).optional().describe("The option that holds the size, when it isn't the one named Size"),
          color: z.string().max(100).optional().describe("Only when no option holds the colour"),
          size: z.string().max(100).optional().describe("Only when no option holds the size"),
          size_labels: z.record(z.string(), z.string().max(100)).optional().describe('Short labels, for example {"M Recommended 85 105kg":"M"}'),
        })).min(1).max(30),
        note: z.string().max(500).optional().describe("For live products: where the details came from, in plain words"),
      },
    },
    async ({ products, note }) => {
      const results: { product_id: string; done: "saved" | "waiting_for_approval" | "failed"; problem?: string }[] = [];
      for (let start = 0; start < products.length; start += 3)
        results.push(...(await Promise.all(products.slice(start, start + 3).map(async (entry) => {
          try {
            await requireCatalogFeature((await getCatalogProduct(entry.product_id, storeId))?.storefront_id);
            const saved = await saveGoogleDetails(entry.product_id, {
              category: entry.category, gender: entry.gender, ageGroup: entry.age_group, colorOption: entry.color_option, sizeOption: entry.size_option,
              color: entry.color, size: entry.size, sizes: entry.size_labels,
            }, storeId, caller.connection.id, note);
            return { product_id: entry.product_id, done: saved.waitingForApproval ? "waiting_for_approval" as const : "saved" as const };
          } catch (error) {
            if (!(error instanceof HttpError)) console.error("Google details not suggested");
            return { product_id: entry.product_id, done: "failed" as const, problem: error instanceof HttpError ? error.message : "It couldn't be saved. Try again." };
          }
        }))));
      return { results, next: "Live products have NOT changed yet. Tell the merchant they can approve them together under Connections, Assistants." };
    },
  );

  tool(
    "build",
    "suggest_cj_options",
    {
      title: "Offer a CJ product's real sizes and colours",
      annotations: write,
      description:
        "For a product already linked to a CJ page: gives it the sizes and colours CJ has in stock, each matched to its own CJ SKU, with CJ's photo per colour. Options the product already has keep their price and stock; new ones start at its current price. On a live product this is a suggestion the merchant must approve; on a draft it is saved. Leave choices out for everything in stock (up to 50 options).",
      input: {
        product_id: z.string(),
        choices: z.record(z.string(), z.array(z.string().max(60)).min(1).max(60)).optional().describe('Only these, for example {"Color":["Black","Khaki"],"Size":["S","M","L"]}'),
        copy_photos: z.boolean().optional().describe("Copy CJ's photo for each colour (default true)"),
        note: z.string().max(500).optional().describe("A plain-words note for the merchant, such as sizes that cost more"),
      },
    },
    async (input) => {
      await enforceScopedRateLimit("supplier-lookup", storeId);
      return offerCjOptions(storeId, caller.connection.id, input);
    },
  );

  tool(
    "build",
    "create_digital_product_draft",
    {
      title: "Create a digital product draft",
      annotations: write,
      description:
        "Creates a draft digital product (guide, template, toolkit). Add the cover image and the PDF/ZIP afterwards with import_file. Optionally links the research idea it came from.",
      input: {
        name: z.string().min(1).max(120),
        slug: z
          .string()
          .describe("URL: lowercase letters, numbers, hyphens (/p/<slug>)"),
        tagline: z.string().max(200).optional(),
        description: z.string().max(10000).optional(),
        includes: z.array(z.string().max(200)).max(12).optional(),
        price_cents: z.number().int().min(50),
        currency: z
          .string()
          .optional()
          .describe("usd (default), gbp, eur, cad, aud"),
        research_idea_id: z.string().optional(),
      },
    },
    ({ price_cents, research_idea_id, ...fields }) =>
      createDigitalDraft(
        { ...fields, price: price_cents },
        research_idea_id,
        storeId,
      ),
  );

  tool(
    "read",
    "list_email_campaigns",
    {
      title: "List email campaigns",
      annotations: read,
      description:
        "The workspace's recent email campaigns (drafts and sent) and how many subscribers agreed to marketing emails.",
      input: {},
    },
    () => assistantCampaigns(storeId),
  );

  tool(
    "build",
    "save_email_campaign_draft",
    {
      title: "Save an email campaign draft",
      annotations: write,
      description:
        "Writes a marketing email as a draft, or revises a draft by campaign_id. Check list_email_campaigns for list sizes, and choose lists that fit the products. body is plain text; blank lines separate paragraphs. product_ids showcases up to 3 published products as cards with image, price and a Shop now link (find ids with list_products). The button is optional and needs both a label and an https:// link. Never sends: the owner reviews, tests and sends it in the admin.",
      input: {
        campaign_id: z.string().optional().describe("An existing draft to revise"),
        subject: z.string().min(1).max(150),
        body: z.string().min(1).max(10000),
        button_label: z.string().max(40).optional(),
        button_url: z.string().max(500).optional(),
        product_ids: z.array(z.string()).max(3).optional(),
        lists: z.array(z.enum(["digital", "physical", "other"])).min(1).optional()
          .describe("Who gets it: digital (digital-product subscribers and buyers), physical (shipped-product subscribers and buyers), other (not linked to a product yet). Someone on both gets it once. Leave out for everyone; match it to the products showcased."),
        buyers_only: z.boolean().optional().describe("Only people who have bought from the store"),
        review: REVIEW_INPUT.nullable().optional().describe("A buyer's review shown word for word, by id from list_reviews. The email must go to just the one store that sells the product (brands). Leave out to keep the draft's review; null removes it."),
        brands: z.array(z.string()).max(15).optional()
          .describe("Keep to these brands: storefront ids from list_email_campaigns, or \"standalone\" for products outside any storefront. A campaign for one storefront is sent under that storefront's name. Leave out for every brand."),
      },
    },
    (input) => assistantSaveCampaign(input, storeId),
  );

  tool(
    "read",
    "list_sales",
    {
      title: "List sales",
      annotations: read,
      description:
        "The workspace's sales with their state (Draft, Scheduled, Running, Ended, Stopped), offer, code, dates and results (views, sign-ups, orders, revenue), plus the storefronts, collections and products to use in save_sale_draft and which parts are available.",
      input: {},
    },
    () => assistantSales(storeId),
  );

  tool(
    "build",
    "save_sale_draft",
    {
      title: "Save a sale draft",
      annotations: write,
      description:
        "Drafts a sale in one storefront, or revises a draft by sale_id (only fields you pass change). PodStore writes each part's words from the offer and dates unless you pass texts. The code works only on what the sale covers, only in that storefront. Returns the profit left per product in the worst order that could happen (bundle price, a creator's commission and free delivery counted too), and what that leaves out. Tell the merchant about any warning. Never starts a sale or sends its email: the merchant does both in the dashboard.",
      input: {
        sale_id: z.string().optional().describe("A draft sale to revise"),
        storefront_id: z.string().optional().describe("Required for a new sale"),
        name: z.string().max(60).optional().describe("Only the merchant sees it"),
        percent_off: z.number().int().min(1).max(90).optional(),
        amount_off: z.number().min(0.01).max(1000).optional().describe("US dollars off the whole order, instead of percent_off"),
        scope: z.enum(["storefront", "collection", "products"]).optional(),
        collection_id: z.string().optional(),
        product_ids: z.array(z.string()).max(100).optional(),
        code: z.string().max(24).optional(),
        starts_at: z.string().optional().describe("ISO 8601; leave out to begin when the merchant starts it"),
        ends_at: z.string().optional().describe("ISO 8601; required for a new sale"),
        time_zone: z.string().max(60).optional().describe("The merchant's IANA time zone, used in the words shoppers read"),
        appears_in: z.array(z.enum(SALE_PARTS)).min(1).optional(),
        ask_for_email: z.boolean().optional().describe("The pop-up shows the code after an email sign-up"),
        texts: z.object({
          announcement: z.string().max(180).optional(), countdown_label: z.string().max(80).optional(),
          popup_heading: z.string().max(120).optional(), popup_body: z.string().max(400).optional(),
          email_subject: z.string().max(150).optional(), email_body: z.string().max(10000).optional(),
        }).optional(),
      },
    },
    (input) => assistantSaveSale(input, storeId),
  );

  tool(
    "read",
    "list_reviews",
    {
      title: "List reviews to use in marketing",
      annotations: read,
      description:
        "Buyers' published reviews that may be shown in storefront blocks, pop-ups and emails: verified purchases where the buyer agreed to marketing use. Each has its rating, exact words, the name the buyer chose, its product and its numbered sentences. Use them only by id through the review fields, never as typed text, and never write, reword or translate a review.",
      input: { storefront_id: z.string().optional().describe("Only reviews of this storefront's products") },
    },
    (input) => assistantReviews(storeId, input.storefront_id),
  );

  tool(
    "read",
    "list_popups",
    {
      title: "List pop-up campaigns",
      annotations: read,
      description:
        "The workspace's storefront pop-up campaigns (Pop-up campaigns app) with their state (Draft, Scheduled, Running, Paused, Ended), content, display rules and results (views, clicks, sign-ups, orders from their code), plus the templates, storefronts and discount codes to use in save_popup_draft.",
      input: {},
    },
    () => assistantPopups(storeId),
  );

  tool(
    "build",
    "save_popup_draft",
    {
      title: "Save a pop-up campaign draft",
      annotations: write,
      description:
        "Creates a storefront pop-up as a draft from a template (filled in with good defaults), or revises a draft or paused one by popup_id. Only fields you pass change. Use discount codes listed by list_popups (offer 'code' shows the code with a copy button; offer 'email' reveals it after the visitor signs up for the email list). Dates are ISO 8601; a countdown needs ends_at. Never goes live: the owner previews it and presses Go live in the admin.",
      input: {
        popup_id: z.string().optional().describe("A draft or paused pop-up to revise"),
        template: z.enum(POPUP_TEMPLATES.map((t) => t.key) as [string, ...string[]]).optional().describe("For a new pop-up: the template to start from"),
        name: z.string().min(1).max(80).optional(),
        content: z.object({
          layout: z.enum(POPUP_LAYOUTS).optional(),
          position: z.enum(POPUP_POSITIONS).optional().describe("slide: bottom-right/bottom-left; bar: top/bottom"),
          theme: z.enum(POPUP_THEMES).optional().describe("brand uses the storefront's own colours"),
          colors: z.object({ background: z.string(), text: z.string(), accent: z.string() }).optional().describe("#rrggbb, for theme custom"),
          imagePlacement: z.enum(POPUP_IMAGE_PLACEMENTS).optional(),
          eyebrow: z.string().max(40).optional(),
          heading: z.string().max(120).optional(),
          body: z.string().max(400).optional(),
          buttonLabel: z.string().max(40).optional(),
          buttonTarget: z.string().max(500).optional().describe("shop, home, product:<id>, collection:<id>, a /path on the storefront, or an https:// link"),
          dismissLabel: z.string().max(40).optional(),
          offer: z.enum(POPUP_OFFERS).optional(),
          emailPlaceholder: z.string().max(40).optional(),
          successHeading: z.string().max(80).optional(),
          successBody: z.string().max(300).optional(),
          countdown: z.boolean().optional(),
          productId: z.string().nullable().optional().describe("A product to feature as a card"),
          review: REVIEW_INPUT.nullable().optional().describe("A buyer's review as a card (not in the bar layout), by id from list_reviews; it shows only in the storefront that sells the product"),
          decoration: z.enum(POPUP_DECORATIONS).optional(),
        }).optional(),
        rules: z.object({
          trigger: z.enum(POPUP_TRIGGERS).optional(),
          delaySeconds: z.number().int().min(0).max(120).optional(),
          scrollPercent: z.number().int().min(5).max(100).optional(),
          pages: z.enum(POPUP_PAGES).optional(),
          productIds: z.array(z.string()).max(50).optional().describe("For pages = selected"),
          visitors: z.enum(POPUP_VISITORS).optional(),
          frequency: z.enum(POPUP_FREQUENCIES).optional(),
          devices: z.enum(POPUP_DEVICES).optional(),
        }).optional(),
        starts_at: z.string().nullable().optional(),
        ends_at: z.string().nullable().optional(),
        storefront_ids: z.array(z.string()).max(20).optional().describe("Storefronts it shows on; empty for every storefront"),
        discount_code: z.string().nullable().optional(),
        priority: z.number().int().min(0).max(100).optional(),
      },
    },
    (input) => assistantSavePopup(input, storeId),
  );

  tool(
    "build",
    "update_digital_product_draft",
    {
      title: "Update a digital product draft",
      annotations: write,
      description:
        "Changes a draft digital product's text, price or included items. Fields you leave out stay as they are.",
      input: {
        product_id: z.string(),
        name: z.string().min(1).max(120).optional(),
        slug: z.string().optional(),
        tagline: z.string().max(200).optional(),
        description: z.string().max(10000).optional(),
        includes: z.array(z.string().max(200)).max(12).optional(),
        price_cents: z.number().int().min(50).optional(),
        currency: z.string().optional(),
      },
    },
    ({ product_id, price_cents, ...fields }) =>
      updateDigitalDraft(
        product_id,
        {
          ...fields,
          ...(price_cents !== undefined ? { price: price_cents } : {}),
        },
        storeId,
      ),
  );

  tool(
    "build",
    "import_file",
    {
      title: "Add an image or file",
      annotations: write,
      description:
        "Adds a file to a product: store_media (images/videos for a store's media library, also on a live store, where nothing shows until a change using it is approved), cover (a digital product's cover image), or download (its PDF/ZIP). Give one source: a public https url, an upload_id from start_file_upload, or an attached file.",
      input: {
        product_id: z.string(),
        purpose: z.enum(["store_media", "cover", "download"]),
        url: z.string().optional(),
        upload_id: z.string().optional(),
        file: fileSchema.optional(),
        base64: z
          .string()
          .max(1_400_000)
          .optional()
          .describe(
            "Small files (≤1 MB) inline as base64; use start_file_upload for larger ones",
          ),
      },
      meta: { "openai/fileParams": ["file"] },
    },
    async ({ product_id, purpose, url, upload_id, file, base64 }) => {
      const sources = [url, upload_id, file?.download_url, base64].filter(
        Boolean,
      );
      if (sources.length !== 1)
        throw new HttpError(
          400,
          "Give exactly one source: url, upload_id, file or base64.",
        );
      let bytes: Uint8Array;
      let name = "file";
      if (upload_id) {
        const upload = await finishUpload(caller.connection.id, upload_id);
        if (upload.productId !== product_id)
          throw new HttpError(
            400,
            "That upload was started for a different product.",
          );
        bytes = upload.bytes;
        name = upload.filename;
      } else if (base64) {
        bytes = decodeBase64(base64);
        if (bytes.length > 1024 * 1024)
          throw new HttpError(
            400,
            "Inline files can be up to 1 MB. Use start_file_upload for larger ones.",
          );
      } else {
        const downloaded = await downloadFile((url ?? file!.download_url)!);
        bytes = downloaded.bytes;
        name = downloaded.name;
      }
      return purpose === "store_media"
        ? addStoreMedia(product_id, bytes, storeId)
        : attachDigitalFile(product_id, purpose, bytes, name, storeId);
    },
  );

  tool(
    "build",
    "start_file_upload",
    {
      title: "Start a file upload",
      annotations: write,
      description:
        "For sending a file's bytes in pieces when there's no public link: start here, send base64 pieces in order with upload_file_part, then call import_file with the upload_id.",
      input: {
        product_id: z.string(),
        filename: z.string().max(255),
        size_bytes: z
          .number()
          .int()
          .min(1)
          .max(25 * 1024 * 1024),
      },
    },
    async ({ product_id, filename, size_bytes }) => {
      const product = await getCatalogProduct(product_id, storeId);
      if (!product) throw new HttpError(404, "That product wasn't found.");
      return startUpload(
        caller.connection.id,
        product.id,
        filename,
        size_bytes,
      );
    },
  );

  tool(
    "build",
    "upload_file_part",
    {
      title: "Send part of a file",
      annotations: write,
      description:
        "Sends the next base64 piece of an upload (index 0, 1, 2…). Each piece's length must be a multiple of 4 characters, up to 1,000,000.",
      input: {
        upload_id: z.string(),
        index: z.number().int().min(0),
        data: z.string(),
      },
    },
    ({ upload_id, index, data }) =>
      appendUpload(caller.connection.id, upload_id, index, data),
  );

  const siteIdInput = { storefront_id: z.string().uuid().optional() };
  tool(
    "read",
    "list_storefronts",
    {
      title: "List branded storefronts",
      description:
        "Every active brand storefront in this workspace, its catalog count and publishing state. Choose its id for other storefront tools.",
      annotations: read,
      input: {},
    },
    async () => ({
      storefronts: await Promise.all((await listStorefronts(storeId)).map(async (f) => ({
        id: f.id,
        name: f.site_draft?.name ?? f.site_published?.name,
        published: !!f.site_published,
        productCount:
          (f.site_draft ?? f.site_published)?.productIds.length ?? 0,
        editorUrl: `/admin/site/${f.id}`,
        publicUrl: f.site_published
          ? await publicSiteUrl(storeId, f.id)
          : null,
      }))),
    }),
  );
  tool(
    "read",
    "get_storefront",
    {
      title: "Read your storefront",
      annotations: read,
      description:
        "Read the storefront design, revision, publication state and its own products. Set include_workspace_catalog only to retrieve all products in this workspace.",
      input: { ...siteIdInput, include_workspace_catalog: z.boolean().default(false) },
    },
    ({ storefront_id, include_workspace_catalog }) => assistantStorefront(storeId, storefront_id, include_workspace_catalog),
  );
  tool(
    "read",
    "generate_storefront_look",
    {
      title: "Compose a custom look",
      annotations: read,
      description:
        "Generate an accessible starting look from a brand brief and seed. Does not save or publish. Customize the returned look in save_storefront_draft or create_store.",
      input: {
        brief: z.string().max(2000),
        seed: z.number().int().min(0).max(2147483647).default(0),
      },
    },
    async ({ brief, seed }) => ({ look: generateSiteLook(brief, seed) }),
  );
  tool(
    "read",
    "preview_storefront",
    {
      title: "Preview your storefront in chat",
      annotations: read,
      description:
        "Show the saved storefront inside compatible MCP Apps assistants. Includes private draft products and ten-minute image links, no checkout. Other clients get a text summary. Save edits first. Refresh to renew images.",
      input: {
        ...siteIdInput,
        version: z.enum(["draft", "published"]).default("draft"),
      },
      meta: {
        ui: { resourceUri: previewUri, visibility: ["model", "app"] },
        "openai/outputTemplate": previewUri,
        "openai/toolInvocation/invoking": "Preparing your storefront…",
        "openai/toolInvocation/invoked": "Storefront ready to explore",
      },
    },
    ({ version, storefront_id }) =>
      assistantSitePreview(storeId, version, storefront_id),
  );
  tool(
    "build",
    "create_storefront_draft",
    {
      title: "Create a brand storefront draft",
      annotations: write,
      description:
        "Create a new Spotlight or Catalog draft. Put design instructions in brief and approved customer-facing copy in description. Returns the storefront ID and an external draft-preview URL. To edit an existing storefront, use save_storefront_draft.",
      input: {
        name: z.string().min(1).max(80),
        mode: z.enum(["spotlight", "catalog"]),
        brief: z.string().max(2000).default(""),
        description: z.string().max(500).optional(),
        revision: z.number().int().min(0).default(0),
        seed: z.number().int().min(0).max(2147483647).default(0),
      },
    },
    (args) => assistantCreateSite(storeId, args),
  );
  tool(
    "build",
    "save_storefront_draft",
    {
      title: "Save storefront design",
      annotations: write,
      description:
        "Save the complete site from get_storefront, including own colors/fonts/layout, homepage, categories, product selections, pages and navigation. Provide its exact revision. A separate draft is saved even when the store is live; this never publishes. With site.freeShipping set, it also returns the profit left per product when that amount is reached; tell the merchant about any warning.",
      input: {
        ...siteIdInput,
        revision: z.number().int().min(0),
        site: z.record(z.string(), z.unknown()),
      },
    },
    ({ revision, site, storefront_id }) =>
      assistantSaveSite(storeId, revision, site, storefront_id),
  );
  tool(
    "build",
    "save_storefront_details",
    {
      title: "Save a storefront's store details",
      annotations: write,
      description:
        "Set seller name, address, governing law, processing time, returns, support and who pays US delivery once for a storefront. Every draft product follows them unless it sets its own. Send only what changes. Ask the merchant for these facts; never invent them. If a live product would change, this is refused and the merchant changes it in the storefront editor.",
      input: {
        storefront_id: z.string().uuid(),
        seller_name: z.string().max(120).optional(),
        seller_address: z.string().max(300).optional(),
        governing_law: z.string().max(120).optional(),
        processing_days: z.object({ min: z.number().int(), max: z.number().int() }).optional(),
        return_window_days: z.number().int().optional().describe("0 means only damaged, faulty or wrong items"),
        return_shipping_paid_by: z.enum(["customer", "store"]).optional(),
        refund_days: z.number().int().optional(),
        lost_parcel_days: z.number().int().optional(),
        response_time: z.string().max(80).optional(),
        us_shipping: z.enum(["supplier", "free", "rates"]).nullable().optional().describe("supplier: buyers pay the supplier's live price; free: the store pays; rates: the store's own rate; null: follow the account's setting"),
        own_delivery: z.object({ amount_cents: cents, min_days: z.number().int(), max_days: z.number().int() }).optional().describe("The US rate for products the merchant ships themselves"),
      },
    },
    (input) => {
      const policies = Object.fromEntries(Object.entries({
        sellerName: input.seller_name, sellerAddress: input.seller_address, governingLaw: input.governing_law, processingDays: input.processing_days,
        returnWindowDays: input.return_window_days, returnShippingPaidBy: input.return_shipping_paid_by, refundDays: input.refund_days,
        lostParcelDays: input.lost_parcel_days, responseTime: input.response_time,
      }).filter(([, value]) => value !== undefined));
      const own = input.own_delivery;
      return assistantSaveDetails(storeId, input.storefront_id, {
        policies, usShipping: input.us_shipping,
        ...(own ? { delivery: { amount: own.amount_cents, minDays: own.min_days, maxDays: own.max_days } } : {}),
      });
    },
  );
  tool(
    "build",
    "start_storefront_image_upload",
    {
      title: "Start a storefront image upload",
      annotations: write,
      description:
        "Start sending a logo or homepage image in chunks (up to 4 MB). Send upload_file_part then import_storefront_image with this upload ID. No product is required.",
      input: {
        filename: z.string().max(200),
        size_bytes: z
          .number()
          .int()
          .min(1)
          .max(4 * 1024 * 1024),
      },
    },
    ({ filename, size_bytes }) =>
      startUpload(caller.connection.id, null, filename, size_bytes),
  );
  tool(
    "build",
    "import_storefront_image",
    {
      title: "Add a storefront logo or photo",
      annotations: write,
      description:
        "Upload a PNG, JPG, WebP or AVIF for logoPath or heroImagePath. Give exactly one source: public HTTPS URL, file, upload_id from start_storefront_image_upload, or base64 (up to 1 MB inline). Maximum image 4 MB. Returns an owned path; save it in the site draft.",
      input: {
        url: z.string().optional(),
        file: fileSchema.optional(),
        upload_id: z.string().optional(),
        base64: z.string().max(1400000).optional(),
      },
      meta: { "openai/fileParams": ["file"] },
    },
    async ({ url, file, upload_id, base64 }) => {
      if (
        [url, file?.download_url, upload_id, base64].filter(Boolean).length !==
        1
      )
        throw new HttpError(400, "Give exactly one image source.");
      let bytes: Uint8Array;
      if (upload_id) {
        const upload = await finishUpload(caller.connection.id, upload_id);
        if (upload.productId !== null)
          throw new HttpError(
            400,
            "Use an upload started for storefront imagery.",
          );
        bytes = upload.bytes;
      } else if (base64) {
        bytes = decodeBase64(base64);
        if (bytes.length > 1024 * 1024)
          throw new HttpError(
            400,
            "Use chunk upload for images larger than 1 MB.",
          );
      } else
        bytes = (await downloadFile(url ?? file!.download_url, 4 * 1024 * 1024))
          .bytes;
      return assistantSiteImage(storeId, bytes);
    },
  );
  const profitAccepted = z.boolean().optional().describe(PROFIT_ACCEPTED);
  const deliveryText = z.enum(["correct", "keep"]).optional().describe(DELIVERY_TEXT_CHOICE);
  const confirmed = {
    ...siteIdInput,
    revision: z.number().int().min(0),
    confirm_name: z.string().min(1).max(120),
  };
  tool(
    "manage",
    "publish_product",
    {
      title: "Publish a ready product",
      annotations: write,
      description:
        "Publish an owned physical or digital product after the user requests publication. Requires the exact name and revision. Runs the admin file, shipping, policies and merchant Stripe checks; does not charge a customer. Refused with PROFIT_CHECK the first time when it could lose money or its cost isn't known: ask the merchant for the cost, or for their go-ahead. Refused with DELIVERY_TEXT when text on its page gives another delivery price than its setting.",
      input: { ...confirmed, product_id: z.string(), profit_warning_accepted: profitAccepted, delivery_text: deliveryText },
    },
    ({ product_id, revision, confirm_name, profit_warning_accepted, delivery_text }) =>
      assistantPublishProduct(storeId, product_id, revision, confirm_name, profit_warning_accepted, delivery_text),
  );
  tool(
    "manage",
    "list_product_suggestions",
    {
      title: "Changes waiting for approval",
      annotations: read,
      description:
        "Suggested changes to live products that are waiting for approval: each option's price, supplier cost and what the merchant keeps (cents), what would be removed, and whether it can still be approved. Read it before decide_product_suggestion.",
      input: { product_id: z.string().optional().describe("Only this product's") },
    },
    ({ product_id }) => waitingForAssistant(storeId, product_id),
  );
  tool(
    "manage",
    "decide_product_suggestion",
    {
      title: "Approve or decline a suggested change",
      annotations: { ...write, destructiveHint: true },
      description:
        "Approve or decline ONE suggested change to a live product, only after the merchant has seen what it changes and asked for this decision on this product. Approving updates the live product straight away, including removing options. Requires the suggestion_id and exact product name from list_product_suggestions. Refused when the product changed since. Recorded under your connection's name.",
      input: {
        suggestion_id: z.string().uuid(),
        confirm_name: z.string().min(1).max(120).describe("The exact product_name"),
        decision: z.enum(["approve", "decline"]),
        profit_warning_accepted: profitAccepted,
        delivery_text: deliveryText,
      },
    },
    (input) => assistantConfirm(() => assistantDecideSuggestion(storeId, caller.connection.name, input)),
  );
  tool(
    "manage",
    "publish_storefront",
    {
      title: "Publish storefront design",
      annotations: write,
      description:
        "Publish the saved storefront draft after the user requests going live. Requires its exact revision/name and a ready merchant Stripe account. Also publishes every draft product in its catalog through the product readiness checks; products that fail them stay hidden and are returned in held with the reason. Refused with PROFIT_CHECK when a new free-shipping amount could lose money, or a product going on sale has no known cost, until the merchant gives the cost or accepts that, and with DELIVERY_TEXT when a page gives another delivery price than the product's setting. Changes the public site.",
      input: { ...confirmed, profit_warning_accepted: profitAccepted, delivery_text: deliveryText },
    },
    ({ revision, confirm_name, storefront_id, profit_warning_accepted, delivery_text }) =>
      assistantManageSite(
        storeId,
        "publish",
        revision,
        confirm_name,
        storefront_id,
        profit_warning_accepted,
        delivery_text,
      ),
  );
  tool(
    "manage",
    "unpublish_storefront",
    {
      title: "Take storefront offline",
      annotations: { ...write, destructiveHint: true },
      description:
        "Remove the published brand storefront after the user requests this. Keeps its draft, products, product pages and order history. Requires its exact revision/name.",
      input: confirmed,
    },
    ({ revision, confirm_name, storefront_id }) =>
      assistantManageSite(
        storeId,
        "unpublish",
        revision,
        confirm_name,
        storefront_id,
      ),
  );
  tool(
    "manage",
    "delete_storefront",
    {
      title: "Delete storefront design",
      annotations: { ...write, destructiveHint: true },
      description:
        "Delete saved and published storefront design, homepage, categories and navigation after the user requests deletion of this exact storefront. Keeps products and orders. Cannot be undone in the app. Requires its exact revision/name.",
      input: confirmed,
    },
    ({ revision, confirm_name, storefront_id }) =>
      assistantManageSite(
        storeId,
        "delete",
        revision,
        confirm_name,
        storefront_id,
      ),
  );
  tool(
    "manage",
    "delete_product_store",
    {
      title: "Delete a product store",
      annotations: { ...write, destructiveHint: true },
      description:
        "Remove one physical product store and take its page offline, only after the user requests deletion of this exact store. Retains past orders and files. Cannot be undone in the app. Requires exact revision/name from get_store.",
      input: { ...confirmed, product_id: z.string() },
    },
    ({ product_id, revision, confirm_name }) =>
      deleteStoreProduct({ id: product_id, revision, confirm_name }, storeId),
  );
  tool(
    "build",
    "create_storefront_product",
    {
      title: "Add a product to a storefront",
      description:
        "Create a catalog item inside one owned branded storefront, not a standalone store. Automatically adds its id to that storefront draft productIds. Use get_store/save_store_draft to complete physical variants/media/shipping, and ask the merchant what one costs them (unit_cost, supplier_shipping); digital products use update_digital_product_draft/import_file. Storefront products use their parent storefront look.",
      annotations: write,
      input: {
        storefront_id: z.string().uuid(),
        kind: z.enum(["physical", "digital"]),
        name: z.string().min(1).max(120),
        slug: z.string(),
        tagline: z.string().max(200).optional(),
        description: z.string().max(10000).optional(),
        price_cents: z.number().int().min(50).optional(),
        currency: z.string().optional(),
      },
    },
    async ({
      storefront_id,
      kind,
      name,
      slug,
      tagline,
      description,
      price_cents,
      currency,
    }) =>
      kind === "physical"
        ? createStore({ name, slug, storefrontId: storefront_id }, storeId)
        : createDigitalDraft(
            {
              name,
              slug,
              tagline,
              description,
              price: price_cents,
              currency,
              storefrontId: storefront_id,
            },
            undefined,
            storeId,
          ),
  );
  tool(
    "build",
    "add_cj_product_to_storefront",
    {
      title: "Add a CJ product to a storefront",
      annotations: { ...write, openWorldHint: true },
      description:
        "Creates one draft straight in a storefront from a CJ product link, with the supplier's photos, options, SKUs, costs, stock and US delivery, and the storefront's own seller, returns and delivery rule. No single-product store is made. Call get_cj_product_options first and show the merchant the options, costs and photos; they choose what to sell and the prices. Tell them to use only photos they have the right to use. Nothing goes on sale until they publish.",
      input: {
        storefront_id: z.string().uuid(),
        url: z.string().url().max(500).describe("The product's CJ page link"),
        name: z.string().min(1).max(120).describe("The product's name in the shop"),
        description: z.string().max(5000).optional().describe("Plain text. Never invent facts; leave out delivery and returns promises"),
        options: z.array(z.object({ vid: z.string().max(100).describe("The option's vid from get_cj_product_options"), price_cents: z.number().int().min(50) })).min(1).max(50),
        image_urls: z.array(z.string().url().max(1000)).max(24).optional().describe("Photos to use, from get_cj_product_options"),
        research_idea_id: z.string().uuid().optional().describe("Links the saved idea to the new product"),
        add_again: z.boolean().optional().describe("Only when the merchant wants a second copy of a product the storefront already has"),
      },
    },
    async ({ storefront_id, url, name, description, options, image_urls, research_idea_id, add_again }) => {
      await enforceScopedRateLimit("supplier-lookup", storeId);
      return addCjProduct(storeId, {
        storefrontId: storefront_id, url, name, description: description ?? "", images: image_urls ?? [],
        picks: options.map((option) => ({ vid: option.vid, price: option.price_cents })), ideaId: research_idea_id, again: add_again === true,
      });
    },
  );
  tool(
    "build",
    "move_store_to_storefront",
    {
      title: "Move a draft store into a storefront",
      annotations: write,
      description:
        "Turns a DRAFT single-product store into a product of a storefront. Its page, photos, options and prices stay, nothing is copied, and it follows the storefront's look and store details. Its address changes. Do it only when the merchant asks. A live store has to be unpublished by the merchant first.",
      input: { product_id: z.string().max(100), storefront_id: z.string().uuid() },
    },
    async ({ product_id, storefront_id }) => moveToStorefront(storeId, { productId: product_id, storefrontId: storefront_id }),
  );
  tool(
    "build",
    "create_storefront_preview_link",
    {
      title: "Create external storefront preview",
      description:
        "Create a shareable draft-preview URL that opens outside the admin, without login. Includes only this storefront catalog. Anyone with the link can view the draft for seven days; checkout is disabled. Links can be revoked. Requires storefront_id when multiple stores exist.",
      annotations: write,
      input: siteIdInput,
    },
    async ({ storefront_id }) => {
      const row = await resolveStorefront(storeId, storefront_id, true),
        owner = (await getStore(storeId)).owner_user_id;
      if (!row || !owner)
        throw new HttpError(404, "Save a storefront draft first.");
      return createStorefrontPreview(storeId, owner, row.id);
    },
  );
  tool(
    "build",
    "revoke_storefront_preview_links",
    {
      title: "Revoke shared storefront previews",
      description:
        "Revoke all external draft-preview links for one storefront. No live site, products or orders are changed.",
      annotations: write,
      input: siteIdInput,
    },
    async ({ storefront_id }) => {
      const row = await resolveStorefront(storeId, storefront_id, true),
        owner = (await getStore(storeId)).owner_user_id;
      if (!row || !owner) throw new HttpError(404, "Storefront not found.");
      return revokeStorefrontPreviews(storeId, owner, row.id);
    },
  );
  return server;
}
