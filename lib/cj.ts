import { requireFeature } from "./platform-features";
import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import type { CjDetail, CjProduct } from "./research.types";
import { splitCjOptions, type CjProductDetails } from "./cj-options";
import { isAccessFailure, reportIntegrationFailure, reportIntegrationOk } from "./integration-health";

// CJ Dropshipping API 2.0 (developers.cjdropshipping.com), for supplier costs on the research board.
// Needs CJ_API_KEY. CJ hands out an access token for the key and limits how often it may be asked for,
// so the token is kept in integration_tokens and shared by every server instance until it nears expiry.
// All CJ prices are USD; the board stores them in cents.

const API = "https://developers.cjdropshipping.com/api2.0/v1";
/** Ask for a fresh token this long before the current one expires. */
const REFRESH_MARGIN = 3 * 86400_000;

type Envelope<T> = {
  code?: number;
  result?: boolean;
  success?: boolean;
  message?: string;
  data?: T;
};

/** A merchant's own CJ account, used for everything asked inside `runWithCjAccount` (lib/cj-connections.ts). */
export type CjAccount = { id: string; token(fresh: boolean): Promise<string>; failed(message: string): Promise<void> };
const merchant = new AsyncLocalStorage<CjAccount>();
export const runWithCjAccount = <T>(account: CjAccount, work: () => Promise<T>) => merchant.run(account, work);
/** Saved CJ answers belong to the account that asked: CJ's prices can differ between accounts. */
export const cjCacheKey = (key: string) => `${merchant.getStore()?.id ?? ""}|${key}`;

/** PodStore's own key is set in this environment. */
export const cjPlatformConfigured = () => !!process.env.CJ_API_KEY?.trim();
/** CJ can be asked here: with the merchant's account, or with PodStore's key. */
export const cjConfigured = () => !!merchant.getStore() || cjPlatformConfigured();

/** "12.5", 12.5 or a range like "3.20-4.10" (the lowest variant price) to cents. */
export function toCents(value: unknown): number | null {
  const first =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number.parseFloat(value.split(/\s*-{1,2}\s*/)[0])
        : NaN;
  return Number.isFinite(first) && first >= 0 ? Math.round(first * 100) : null;
}

export async function requestCjToken(apiKey: string) {
  const response = await fetch(`${API}/authentication/getAccessToken`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ apiKey }),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await response.json().catch(() => ({}))) as Envelope<{
    accessToken?: string;
    accessTokenExpiryDate?: string;
  }>;
  const token = body.data?.accessToken;
  // A CJ outage or the token rate limit isn't a key problem: say so, and don't raise the access alert.
  if (response.status >= 500 || response.status === 429 || body.code === 1600200)
    throw new HttpError(504, "CJ couldn't issue an access token right now. Try again in a moment.");
  if (!response.ok || !body.result || !token)
    throw new HttpError(
      502,
      body.message
        ? `CJ didn't accept the API key: ${body.message.slice(0, 160)}`
        : "CJ didn't accept the API key.",
    );
  const expiry = Date.parse(body.data?.accessTokenExpiryDate ?? "");
  // CJ's tokens last 180 days; assume 14 if it doesn't say, so a bad date never pins a dead token.
  return {
    token,
    expiresAt: new Date(
      Number.isNaN(expiry) ? Date.now() + 14 * 86400_000 : expiry,
    ).toISOString(),
  };
}

async function accessToken(forceNew = false) {
  const own = merchant.getStore();
  if (own) return own.token(forceNew);
  const apiKey = process.env.CJ_API_KEY?.trim();
  if (!apiKey)
    throw new HttpError(
      503,
      "Add CJ_API_KEY to this environment to search CJ from here.",
    );
  const supabase = getSupabase();
  if (!forceNew) {
    const { data } = await supabase
      .from("integration_tokens")
      .select("access_token, expires_at")
      .eq("provider", "cj")
      .maybeSingle();
    const saved = data as { access_token: string; expires_at: string } | null;
    if (saved && Date.parse(saved.expires_at) - Date.now() > REFRESH_MARGIN)
      return saved.access_token;
  }
  const fresh = await requestCjToken(apiKey).catch(async (error) => {
    // Refused, not a passing outage: tell the platform owner.
    if (error instanceof HttpError && error.status === 502) await reportIntegrationFailure("cj", error.message);
    throw error;
  });
  await supabase.from("integration_tokens").upsert({
    provider: "cj",
    access_token: fresh.token,
    expires_at: fresh.expiresAt,
    updated_at: new Date().toISOString(),
  });
  return fresh.token;
}

// CJ allows 1 request a second on the free level (more on paid levels) and answers 429 / 1600200 past it.
// Calls from one server instance are spaced out, and a rate-limited call waits once and tries again.
const SPACING = process.env.NODE_ENV === "test" ? 0 : 1100;
const RATE_WAIT = process.env.NODE_ENV === "test" ? 0 : 2000;
// Each CJ account has its own allowance.
const nextSlot = new Map<string, number>();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function takeSlot() {
  const now = Date.now();
  const account = merchant.getStore()?.id ?? "", next = nextSlot.get(account) ?? 0;
  const wait = Math.max(0, next - now);
  if (nextSlot.size > 1000) nextSlot.clear();
  nextSlot.set(account, Math.max(now, next) + SPACING);
  if (wait) await sleep(wait);
}

async function cj<T>(
  path: string,
  init: RequestInit = {},
  retried = false,
  rateRetried = false,
): Promise<T> {
  const token = await accessToken(retried);
  await takeSlot();
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        "CJ-Access-Token": token,
        ...init.headers,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    // 504, not 502: the daily check reads 502 as "CJ answered and no longer lists this product".
    throw new HttpError(504, "Couldn't reach CJ. Try again in a moment.");
  }
  const body = (await response.json().catch(() => ({}))) as Envelope<T>;
  // 1600001: the token was rejected (expired or replaced). Get a new one once and retry.
  if ((response.status === 401 || body.code === 1600001) && !retried)
    return cj(path, init, true, rateRetried);
  if (response.status === 429 || body.code === 1600200) {
    if (!rateRetried) {
      await sleep(RATE_WAIT);
      return cj(path, init, retried, true);
    }
    throw new HttpError(
      429,
      "CJ is limiting requests right now. Wait a few seconds and try again.",
    );
  }
  if (response.status >= 500)
    throw new HttpError(
      504,
      "CJ is having trouble right now. Try again in a moment.",
    );
  if (!response.ok || body.result === false || body.data === undefined) {
    const error = new HttpError(
      502,
      body.message
        ? `CJ: ${body.message.slice(0, 160)}`
        : "CJ couldn't answer that request.",
    );
    // Rejected even with a fresh token, or CJ says the account's API access is off: alert the platform owner.
    if (response.status === 401 || response.status === 403 || body.code === 1600001 || isAccessFailure(error))
      await (merchant.getStore()?.failed(error.message) ?? reportIntegrationFailure("cj", error.message));
    throw error;
  }
  if (!merchant.getStore()) await reportIntegrationOk("cj");
  return body.data;
}

/** CJ's product page address: the name as a slug, then the product id. */
export function cjProductUrl(name: string, pid: string) {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "product";
  return `https://cjdropshipping.com/product/${slug}-p-${encodeURIComponent(pid)}.html`;
}

type ListV2 = {
  content?: {
    productList?: {
      id?: string;
      nameEn?: string;
      bigImage?: string;
      sellPrice?: string | number;
      categoryName?: string;
      threeCategoryName?: string;
      listedNum?: number;
      warehouseInventoryNum?: number | string;
      deliveryCycle?: number | string;
    }[];
  }[];
};

const count = (value: unknown) => {
  const number =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : NaN;
  return Number.isFinite(number) && number >= 0 ? Math.floor(number) : null;
};

/** `usStock`: only products CJ holds in its US warehouses (listV2's countryCode filter), which arrive in days, not weeks. */
export async function searchCj(
  keyword: string,
  usStock = false,
): Promise<CjProduct[]> {
  await requireFeature("research");

  const params = new URLSearchParams({
    keyWord: keyword,
    page: "1",
    size: "24",
    ...(usStock ? { countryCode: "US" } : {}),
  });
  const data = await cj<ListV2>(`/product/listV2?${params}`);
  return (data.content ?? [])
    .flatMap((group) => group.productList ?? [])
    .filter((product) => product.id && product.nameEn)
    .map((product) => ({
      id: product.id!,
      name: product.nameEn!.slice(0, 200),
      image: product.bigImage?.startsWith("https://") ? product.bigImage : null,
      cost: toCents(product.sellPrice),
      category: product.threeCategoryName ?? product.categoryName ?? null,
      listed: typeof product.listedNum === "number" ? product.listedNum : null,
      url: cjProductUrl(product.nameEn!, product.id!),
      stock: count(product.warehouseInventoryNum),
      deliveryDays: count(product.deliveryCycle),
      usStock,
    }));
}

type Inventory = { countryCode?: string; totalInventory?: number | string };
type DetailVariant = {
  vid?: string;
  variantSku?: string;
  variantSellPrice?: number | string;
  inventories?: Inventory[] | null;
};

/** A variant's stock across CJ's warehouses, and in the US. Null when CJ didn't say (never read as sold out). */
export function variantStock(inventories: Inventory[] | undefined) {
  if (!Array.isArray(inventories)) return { total: null, us: null };
  let total = 0;
  let us = 0;
  for (const inventory of inventories) {
    const amount = count(inventory.totalInventory) ?? 0;
    total += amount;
    if (inventory.countryCode?.toUpperCase() === "US") us += amount;
  }
  return { total, us };
}

type Stock = ReturnType<typeof variantStock>;
type InventoryByPid = {
  variantInventories?: { vid?: string; inventory?: Inventory[] }[];
};

/**
 * Each variant's stock, by CJ variant id. product/query leaves `inventories` empty in practice, so stock
 * comes from its own call. Null when CJ can't say right now: unknown stock is never read as sold out.
 */
export async function cjInventory(
  pid: string,
): Promise<Map<string, Stock> | null> {
  const data = await cj<InventoryByPid>(
    `/product/stock/getInventoryByPid?${new URLSearchParams({ pid })}`,
  ).catch(() => null);
  if (!data || !Array.isArray(data.variantInventories)) return null;
  return new Map(
    data.variantInventories
      .filter((variant) => variant.vid)
      .map((variant) => [variant.vid!, variantStock(variant.inventory)]),
  );
}

const stockFor = (
  variant: DetailVariant,
  inventory: Map<string, Stock> | null,
): Stock =>
  (variant.vid && inventory?.get(variant.vid)) ||
  variantStock(variant.inventories ?? undefined);

type Detail = {
  pid?: string;
  productNameEn?: string;
  bigImage?: string;
  sellPrice?: number | string;
  variants?: DetailVariant[];
};
type Freight = {
  logisticName?: string;
  logisticPrice?: number | string;
  logisticAging?: string;
}[];
type Quote = { cost: number; name: string | null; days: string | null };

/** The cheapest way CJ can ship one unit of a variant from `from` to the US, or null when it can't quote. */
async function cheapestQuote(
  vid: string,
  from: "US" | "CN",
): Promise<Quote | null> {
  // A quote is a bonus: the product is still worth saving when CJ can't quote shipping for it.
  const quotes = await cj<Freight>("/logistic/freightCalculate", {
    method: "POST",
    body: JSON.stringify({
      startCountryCode: from,
      endCountryCode: "US",
      products: [{ quantity: 1, vid }],
    }),
  }).catch(() => [] as Freight);
  return (
    (Array.isArray(quotes) ? quotes : [])
      .map((quote) => ({
        cost: toCents(quote.logisticPrice),
        name: quote.logisticName?.slice(0, 80) ?? null,
        days: quote.logisticAging
          ? `${quote.logisticAging.slice(0, 30)} days`
          : null,
      }))
      .filter((quote): quote is Quote => quote.cost !== null)
      .sort((a, b) => a.cost - b.cost)[0] ?? null
  );
}

/**
 * A product's lowest variant cost and the cheapest CJ shipping for it to the US. When CJ holds that
 * variant in a US warehouse, shipping is quoted from there (days, not weeks), falling back to China.
 */
export async function cjDetail(pid: string): Promise<CjDetail> {
  await requireFeature("research");

  if (!/^[A-Za-z0-9-]{1,64}$/.test(pid))
    throw new HttpError(400, "That CJ product id isn't valid.");
  const product = await cj<Detail>(
    `/product/query?${new URLSearchParams({ pid })}`,
  );
  const variants = (product.variants ?? []).filter((variant) => variant.vid);
  const inventory = variants.length ? await cjInventory(pid) : null;
  const priced = variants
    .map((variant) => ({
      vid: variant.vid!,
      cost: toCents(variant.variantSellPrice),
      stock: stockFor(variant, inventory),
    }))
    .filter((variant) => variant.cost !== null);
  const cheapest = priced.sort((a, b) => a.cost! - b.cost!)[0];
  const cost = cheapest?.cost ?? toCents(product.sellPrice);
  if (cost === null)
    throw new HttpError(502, "CJ didn't return a price for that product.");

  let shipping: Quote | null = null;
  let shipsFrom: CjDetail["shipsFrom"] = null;
  if (cheapest) {
    if ((cheapest.stock.us ?? 0) > 0) {
      shipping = await cheapestQuote(cheapest.vid, "US");
      if (shipping) shipsFrom = "US";
    }
    if (!shipping) {
      shipping = await cheapestQuote(cheapest.vid, "CN");
      if (shipping) shipsFrom = "CN";
    }
  }
  const stocks = variants.map((variant) => stockFor(variant, inventory));
  const known = stocks.some((stock) => stock.total !== null);
  const name = (product.productNameEn ?? "CJ product").slice(0, 200);
  return {
    source: "cj",
    id: pid,
    name,
    url: cjProductUrl(name, pid),
    cost,
    shipping: shipping?.cost ?? null,
    shippingName: shipping?.name
      ? (shipsFrom === "US"
          ? `${shipping.name} (US warehouse)`
          : shipping.name
        ).slice(0, 80)
      : null,
    days: shipping?.days ?? null,
    image: product.bigImage?.startsWith("https://") ? product.bigImage : null,
    variants: variants.length,
    shipsFrom,
    stock: known
      ? stocks.reduce((sum, stock) => sum + (stock.total ?? 0), 0)
      : null,
    usStock: known
      ? stocks.reduce((sum, stock) => sum + (stock.us ?? 0), 0)
      : null,
  };
}

/** CJ's product id from a product page address (…-p-<pid>.html), or null for other links. */
export function cjPidFromUrl(url: string | null) {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (!/(^|\.)cjdropshipping\.com$/.test(parsed.hostname)) return null;
    return (
      decodeURIComponent(parsed.pathname).match(
        /-p-([A-Za-z0-9-]{1,64})\.html$/,
      )?.[1] ?? null
    );
  } catch {
    return null;
  }
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", deg: "°", times: "×" };
/** CJ writes descriptions in HTML. Only the words are kept, one line per paragraph. */
export function plainText(html: unknown) {
  if (typeof html !== "string") return "";
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/h[1-6])\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:#(\d{1,6})|#x([0-9a-f]{1,5})|([a-z]+));/gi, (whole, dec, hex, named) => {
      const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
      return named ? ENTITIES[named.toLowerCase()] ?? " " : code > 31 && code < 0x110000 ? String.fromCodePoint(code) : " ";
    })
    .split("\n").map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n")
    .slice(0, 5000).trim();
}

const text = (value: unknown, max = 120) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const texts = (value: unknown) =>
  Array.isArray(value) ? value.map((entry) => text(entry, 60)).filter(Boolean).slice(0, 8) : [];
const positive = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : null;
};

/**
 * Everything the product editor shows about a CJ product: each option with its price, photo, size, weight
 * and stock. A lookup for any workspace; nothing is ordered. Anything CJ leaves out stays null.
 */
export async function cjProductDetails(pid: string): Promise<CjProductDetails> {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(pid))
    throw new HttpError(400, "That CJ product id isn't valid.");
  type Raw = Omit<Detail, "variants"> & {
    description?: string; productImageSet?: unknown; categoryName?: string; entryCode?: string; productKeyEn?: string;
    productKeyEnSet?: unknown; materialNameEnSet?: unknown; packingNameEnSet?: unknown;
    variants?: (DetailVariant & {
      variantKey?: string; variantImage?: string; variantWeight?: number | string;
      variantLength?: number | string; variantWidth?: number | string; variantHeight?: number | string;
    })[];
  };
  const product = await cj<Raw>(`/product/query?${new URLSearchParams({ pid })}`);
  const raw = (product.variants ?? []).filter(
    (variant) => variant.vid && toCents(variant.variantSellPrice) !== null,
  );
  if (!raw.length) throw new HttpError(404, "CJ has no options for sale on that product.");
  const inventory = await cjInventory(pid);
  // "Color-Size" is in the order the options' own text uses. CJ's list of the same names is in no particular
  // order, so it only counts when there's one of them: a guess would file sizes under Color.
  const inOrder = text(product.productKeyEn).split("-").map((part) => part.trim()).filter(Boolean), names = texts(product.productKeyEnSet);
  const optionNames = inOrder.length && (!names.length || names.length === inOrder.length) ? inOrder : names.length === 1 ? names : [];
  const options = splitCjOptions(optionNames, raw.map((variant) => text(variant.variantKey, 200)));
  const name = text(product.productNameEn, 200) || "CJ product";
  return {
    pid, name, url: cjProductUrl(name, pid),
    image: cjImage(product.bigImage) ? product.bigImage : null,
    category: text(product.categoryName, 160) || null,
    materials: texts(product.materialNameEnSet), packaging: texts(product.packingNameEnSet),
    hsCode: text(product.entryCode, 20) || null,
    optionNames: Object.keys(options[0]),
    images: [...new Set([product.bigImage, ...(Array.isArray(product.productImageSet) ? product.productImageSet : [])].filter(cjImage))].slice(0, 30),
    description: plainText(product.description),
    variants: raw.map((variant, index) => {
      const stock = stockFor(variant, inventory);
      const weight = positive(variant.variantWeight);
      const sides = [variant.variantLength, variant.variantWidth, variant.variantHeight].map(positive);
      const size = sides.every((side) => side !== null) ? (sides as [number, number, number]) : null;
      return {
        vid: variant.vid!, sku: text(variant.variantSku, 120) || null, label: text(variant.variantKey, 200),
        options: options[index], image: cjImage(variant.variantImage) ? variant.variantImage : null,
        cost: toCents(variant.variantSellPrice)!, weight, size, stock: stock.total, usStock: stock.us,
        parcel: weight && size ? `${weight}/${size.join("x")}/${(stock.us ?? 0) > 0 ? "us" : "cn"}` : variant.vid!,
      };
    }),
  };
}

export type CjVariantPrice = {
  vid: string;
  sku: string | null;
  cost: number;
  stock?: number | null;
  usStock?: number | null;
};

/**
 * Every variant's current CJ price and stock, for the daily margin check (lib/margins.ts). Null when CJ
 * answers that it no longer lists the product; a network failure throws instead, so it's never read as that.
 */
export async function cjVariantPrices(
  pid: string,
): Promise<CjVariantPrice[] | null> {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(pid)) return null;
  const product = await cj<Detail>(
    `/product/query?${new URLSearchParams({ pid })}`,
  ).catch((error) => {
    if (error instanceof HttpError && error.status === 502) return null;
    throw error;
  });
  if (!product) return null;
  const inventory = product.variants?.length ? await cjInventory(pid) : null;
  const variants = (product.variants ?? [])
    .map((variant) => {
      const stock = stockFor(variant, inventory);
      return {
        vid: variant.vid ?? "",
        sku: variant.variantSku ?? null,
        cost: toCents(variant.variantSellPrice),
        stock: stock.total,
        usStock: stock.us,
      };
    })
    .filter(
      (
        variant,
      ): variant is {
        vid: string;
        sku: string | null;
        cost: number;
        stock: number | null;
        usStock: number | null;
      } => !!variant.vid && variant.cost !== null,
    );
  if (variants.length) return variants;
  const cost = toCents(product.sellPrice);
  return cost === null
    ? []
    : [{ vid: pid, sku: null, cost, stock: null, usStock: null }];
}

// ---- Orders (lib/cj-orders.ts). Shapes checked against CJ's live API with a sandbox order. ----

export type CjQuote = {
  name: string;
  cost: number;
  minDays: number | null;
  maxDays: number | null;
};

/** Every way CJ can ship these variants from `from` to an address in `to`, cheapest first. */
export async function cjShippingQuotes(
  from: "US" | "CN",
  zip: string | null,
  products: { vid: string; quantity: number }[],
  to = "US",
): Promise<CjQuote[]> {
  const quotes = await cj<Freight>("/logistic/freightCalculate", {
    method: "POST",
    body: JSON.stringify({
      startCountryCode: from,
      endCountryCode: to,
      ...(zip ? { zip } : {}),
      products,
    }),
  });
  return (Array.isArray(quotes) ? quotes : [])
    .flatMap((quote) => {
      const cost = toCents(quote.logisticPrice);
      if (cost === null || !quote.logisticName) return [];
      const [min, max] = (quote.logisticAging ?? "")
        .split("-")
        .map((part) => count(part.trim()));
      return [
        {
          name: quote.logisticName.slice(0, 80),
          cost,
          minDays: min ?? null,
          maxDays: max ?? min ?? null,
        },
      ];
    })
    .sort((a, b) => a.cost - b.cost);
}

/** What's available to spend in the CJ wallet, in cents. */
export async function cjBalance(): Promise<number> {
  const data = await cj<{ amount?: number | string }>(
    "/shopping/pay/getBalance",
  );
  return toCents(data.amount) ?? 0;
}

export type CjOrderInput = {
  orderNumber: string;
  logisticName: string;
  from: "US" | "CN";
  sandbox: boolean;
  address: {
    /** Two-letter country code and its name; the United States when left out. */
    country?: { code: string; name: string };
    name: string;
    line1: string;
    line2: string | null;
    city: string;
    state: string;
    zip: string;
    phone: string | null;
  };
  products: { vid: string; quantity: number; lineId: string }[];
};

/**
 * Places an order with CJ. In production CJ pays it from the wallet balance (payType 2); elsewhere it's a
 * sandbox order that's created but never paid or charged.
 */
export async function cjCreateOrder(input: CjOrderInput) {
  const data = await cj<{
    orderId?: string;
    productAmount?: number | string;
    postageAmount?: number | string;
    orderStatus?: string;
  }>("/shopping/order/createOrderV2", {
    method: "POST",
    body: JSON.stringify({
      orderNumber: input.orderNumber,
      shippingCountryCode: input.address.country?.code ?? "US",
      shippingCountry: input.address.country?.name ?? "United States",
      shippingProvince: input.address.state,
      shippingCity: input.address.city,
      shippingZip: input.address.zip,
      shippingAddress: input.address.line1,
      ...(input.address.line2 ? { shippingAddress2: input.address.line2 } : {}),
      shippingCustomerName: input.address.name,
      ...(input.address.phone ? { shippingPhone: input.address.phone } : {}),
      logisticName: input.logisticName,
      fromCountryCode: input.from,
      payType: input.sandbox ? 3 : 2,
      ...(input.sandbox ? { isSandbox: 1 } : {}),
      products: input.products.map((product) => ({
        vid: product.vid,
        quantity: product.quantity,
        storeLineItemId: product.lineId,
      })),
    }),
  });
  if (!data.orderId)
    throw new HttpError(
      502,
      "CJ didn't confirm the order. Check your CJ orders before trying again.",
    );
  return {
    orderId: data.orderId.slice(0, 64),
    productAmount: toCents(data.productAmount),
    postageAmount: toCents(data.postageAmount),
    status: data.orderStatus || null,
  };
}

export type CjOrderState = {
  status: string | null;
  trackNumber: string | null;
  trackingUrl: string | null;
  carrier: string | null;
  amount: number | null;
};

/** A CJ order's status and tracking. Null when CJ doesn't know the order. */
export async function cjOrderDetail(
  orderId: string,
): Promise<CjOrderState | null> {
  if (!/^[A-Za-z0-9-]{4,64}$/.test(orderId)) return null;
  const data = await cj<{
    orderStatus?: string;
    trackNumber?: string | null;
    trackingUrl?: string | null;
    logisticName?: string | null;
    trackingProvider?: string | null;
    orderAmount?: number | string;
  }>(
    `/shopping/order/getOrderDetail?${new URLSearchParams({ orderId })}`,
  ).catch((error) => {
    if (error instanceof HttpError && error.status === 502) return null;
    throw error;
  });
  if (!data) return null;
  return {
    status: data.orderStatus?.toUpperCase() ?? null,
    trackNumber: data.trackNumber?.trim() || null,
    trackingUrl: data.trackingUrl?.startsWith("https://")
      ? data.trackingUrl
      : null,
    carrier:
      (data.trackingProvider || data.logisticName || "").slice(0, 60) || null,
    amount: toCents(data.orderAmount),
  };
}

// ---- Product photos and CJ's update notifications (lib/cj-webhooks.ts). ----

const CJ_IMAGE_HOST = /(^|\.)cjdropshipping\.com$/;
const cjImage = (value: unknown): value is string => {
  if (typeof value !== "string" || !value.startsWith("https://")) return false;
  try {
    return CJ_IMAGE_HOST.test(new URL(value).hostname);
  } catch {
    return false;
  }
};

/** A product's photos on CJ's CDN: the gallery first, then variant photos, without repeats. */
export async function cjProductImages(
  pid: string,
  max = 12,
): Promise<string[]> {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(pid))
    throw new HttpError(400, "That CJ product id isn't valid.");
  const product = await cj<{
    bigImage?: string;
    productImageSet?: unknown;
    variants?: { variantImage?: string }[];
  }>(`/product/query?${new URLSearchParams({ pid })}`);
  const gallery = Array.isArray(product.productImageSet)
    ? product.productImageSet
    : [];
  return [
    ...new Set(
      [
        product.bigImage,
        ...gallery,
        ...(product.variants ?? []).map((variant) => variant.variantImage),
      ].filter(cjImage),
    ),
  ].slice(0, max);
}

/** Points CJ's order, tracking, stock and product notifications at `url`. CJ test-calls it before saving. */
export async function cjSetWebhooks(url: string) {
  const topic = { type: "ENABLE", callbackUrls: [url] };
  await cj<unknown>("/webhook/set", {
    method: "POST",
    body: JSON.stringify({
      product: topic,
      stock: topic,
      order: topic,
      logistics: topic,
    }),
  });
}

/** Asks CJ for product, variant and stock notifications on these products. Subscriptions last 30 days. */
export async function cjSubscribeProducts(pids: string[]) {
  const valid = [
    ...new Set(pids.filter((pid) => /^[A-Za-z0-9-]{1,64}$/.test(pid))),
  ];
  for (let start = 0; start < valid.length; start += 100) {
    await cj<unknown>("/webhook/product/subscribe", {
      method: "POST",
      body: JSON.stringify({ productIds: valid.slice(start, start + 100) }),
    });
  }
  return valid.length;
}

/** How many products CJ is sending notifications for. 0 also when notifications aren't connected. */
export async function cjSubscribedProducts(): Promise<number> {
  const data = await cj<{ totalRecords?: number }>(
    "/webhook/product/subscribe/list",
  );
  return count(data.totalRecords) ?? 0;
}
