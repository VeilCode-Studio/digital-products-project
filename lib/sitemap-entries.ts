import "server-only";
import type { MetadataRoute } from "next";
import { getSupabase } from "./supabase";
import { getEnv } from "./env";
import { STORE_ID } from "./store-config";
import { legalPath, productPath } from "./storefront-paths";
import { LEGAL_KINDS } from "./site-legal";
import { featureEnabled } from "./platform-features";
import { domainsEnabled } from "./domains";
import { normalizeDomain } from "./domain-rules";
import { parseStoreSite, type StoreSite } from "./store-site";
import { APP_KEYS, withApps, type AppKey } from "./apps";

// Sitemaps, one per address. The platform's lists the main workspace, every published storefront
// and standalone store that has no custom domain of its own; a custom domain's lists only its own
// store's pages. A page appears in exactly one sitemap, under the address it names as canonical.

type Entry = MetadataRoute.Sitemap[number];
type ProductRow = {
  id: string; store_id: string; storefront_id: string | null; kind: string; slug: string;
  price_amount: number | null; updated_at: string | null; page?: { seo?: { hidden?: boolean } } | null;
};
type StorefrontRow = { id: string; store_id: string; is_primary: boolean; site_published: unknown; published_at: string | null };
type DomainRow = { role?: string; hostname: string; store_id: string; product_id: string | null; storefront_id?: string | null };

const date = (value: string | null | undefined) => (value ? new Date(value) : undefined);
/** Digital products need a price to be bought; a page without one is not in search yet. */
const sellable = (p: ProductRow) => p.kind === "physical" || p.price_amount !== null;
/** Installed apps per workspace (lib/workspace-apps.ts); none when they can't be read. */
type Apps = Map<string, AppKey[]>;
async function workspaceApps(): Promise<Apps> {
  const { data, error } = await getSupabase().from("workspace_apps").select("store_id,app_key");
  const apps: Apps = new Map();
  if (error) return apps;
  for (const row of (data ?? []) as { store_id: string; app_key: string }[])
    if ((APP_KEYS as string[]).includes(row.app_key)) apps.set(row.store_id, [...(apps.get(row.store_id) ?? []), row.app_key as AppKey]);
  return apps;
}
/** The owner turned off "Show in search results", with the Search & SEO app (lib/seo-settings.ts). */
const listed = (p: ProductRow, apps: Apps) => p.page?.seo?.hidden !== true || !apps.get(p.store_id)?.includes("seo");

async function publishedProducts(apps: Apps): Promise<ProductRow[]> {
  const { data, error } = await getSupabase()
    .from("products")
    .select("id,store_id,storefront_id,kind,slug,price_amount,updated_at,page")
    .eq("status", "published")
    .is("deleted_at", null);
  if (error) throw new Error("Could not load products for the sitemap");
  return ((data ?? []) as ProductRow[]).filter((p) => sellable(p) && listed(p, apps));
}

async function publishedStorefronts(): Promise<StorefrontRow[]> {
  if (!(await featureEnabled("storefronts"))) return [];
  const { data, error } = await getSupabase()
    .from("storefronts")
    .select("id,store_id,is_primary,site_published,published_at")
    .not("site_published", "is", null)
    .is("deleted_at", null);
  if (error) throw new Error("Could not load storefronts for the sitemap");
  return (data ?? []) as StorefrontRow[];
}

async function activeDomains(): Promise<DomainRow[]> {
  if (!domainsEnabled()) return [];
  const { data, error } = await getSupabase().from("store_domains").select("*").eq("status", "active");
  return error ? [] : ((data ?? []) as DomainRow[]);
}
/** Domains that are their store's address now. An old one still lists its own pages, so search engines find the redirects. */
const current = (domains: DomainRow[]) => domains.filter((d) => (d.role ?? "primary") === "primary");

/** The storefront as shoppers see it: without the settings of apps its workspace hasn't installed. */
function parsed(row: StorefrontRow, apps: Apps): StoreSite | null {
  try {
    return withApps(parseStoreSite(row.site_published), apps.get(row.store_id) ?? []);
  } catch {
    return null;
  }
}

/** A storefront's pages under `base`: home, shop, collections, content pages, gift cards and its products. */
export function storefrontEntries(base: string, site: StoreSite, products: ProductRow[], publishedAt?: string | null): Entry[] {
  const updated = date(publishedAt);
  const mine = products.filter((p) => site.productIds.includes(p.id));
  return [
    ...(site.seo?.hidden ? [] : [{ url: base, lastModified: updated, changeFrequency: "weekly" as const, priority: 1 }]),
    ...(site.mode === "catalog" ? [{ url: `${base}/shop`, lastModified: updated, changeFrequency: "weekly" as const, priority: 0.8 }] : []),
    ...site.collections.filter((c) => c.productIds.length && !c.seo?.hidden).map((c) => ({
      url: `${base}/collections/${c.slug}`, lastModified: updated, changeFrequency: "weekly" as const, priority: 0.8,
    })),
    ...mine.map((p) => ({
      url: `${base}/${p.kind === "physical" ? "s" : "p"}/${encodeURIComponent(p.slug)}`,
      lastModified: date(p.updated_at), changeFrequency: "weekly" as const, priority: 0.9,
    })),
    ...site.pages.filter((page) => !page.seo?.hidden).map((page) => ({ url: `${base}/pages/${page.slug}`, lastModified: updated, changeFrequency: "monthly" as const, priority: 0.5 })),
    ...(site.giftCards?.enabled ? [{ url: `${base}/gift-card`, lastModified: updated, changeFrequency: "monthly" as const, priority: 0.4 }] : []),
  ];
}

/** The platform address's sitemap. */
export async function platformSitemap(): Promise<Entry[]> {
  const app = getEnv().APP_URL;
  const at = (path: string) => new URL(path, app).toString();
  const apps = await workspaceApps();
  const [products, storefronts, domains] = await Promise.all([publishedProducts(apps), publishedStorefronts(), activeDomains()]);
  const productDomains = new Set(current(domains).filter((d) => d.product_id).map((d) => d.product_id));
  const siteDomains = new Set(current(domains).filter((d) => !d.product_id && d.storefront_id).map((d) => d.storefront_id));

  const standalone = products.filter((p) => !p.storefront_id && !productDomains.has(p.id));
  const sites = storefronts.filter((row) => !siteDomains.has(row.id)).flatMap((row) => {
    const site = parsed(row, apps);
    if (!site) return [];
    return storefrontEntries(at(`/sites/${row.id}`), site, products.filter((p) => p.storefront_id === row.id), row.published_at);
  });
  return [
    { url: at("/"), changeFrequency: "weekly", priority: 1 },
    { url: at("/shop"), changeFrequency: "weekly", priority: 0.8 },
    ...standalone.map((p) => ({ url: at(productPath(p)), lastModified: date(p.updated_at), changeFrequency: "weekly" as const, priority: p.store_id === STORE_ID ? 0.9 : 0.8 })),
    ...sites,
    ...[...LEGAL_KINDS.map((kind) => `/${kind}`), "/subscription-terms", ...LEGAL_KINDS.filter((kind) => kind !== "data-deletion").map((kind) => legalPath(kind))]
      .map((path) => ({ url: at(path), changeFrequency: "yearly" as const, priority: 0.3 })),
  ];
}

/** A custom domain's sitemap: its storefront's pages, or its single product's page. Null for unknown hosts. */
export async function domainSitemap(host: string): Promise<Entry[] | null> {
  const hostname = normalizeDomain(host);
  if (!hostname || !domainsEnabled()) return null;
  const domain = (await activeDomains()).find((d) => d.hostname === hostname);
  if (!domain || domain.role === "next") return null;
  const base = `https://${hostname}`;
  const apps = await workspaceApps();
  const products = (await publishedProducts(apps)).filter((p) => p.store_id === domain.store_id);
  if (domain.product_id) {
    const product = products.find((p) => p.id === domain.product_id);
    return product ? [{ url: `${base}/`, lastModified: date(product.updated_at), changeFrequency: "weekly", priority: 1 }] : [];
  }
  // A domain without a storefront named serves the workspace's primary one (lib/site-domains.ts).
  const row = (await publishedStorefronts())
    .filter((s) => s.store_id === domain.store_id && (!domain.storefront_id || s.id === domain.storefront_id))
    .sort((a, b) => Number(b.is_primary) - Number(a.is_primary))[0];
  const site = row && parsed(row, apps);
  return row && site ? storefrontEntries(base, site, products.filter((p) => p.storefront_id === row.id), row.published_at) : [];
}

/**
 * One storefront's own sitemap at <address>/sitemap.xml, so an owner can submit it in Search
 * Console for their store's address (a property can only take sitemaps under its own address).
 * Null when the storefront isn't published.
 */
export async function storefrontSitemap(storeId: string, storefrontId: string, base: string): Promise<Entry[] | null> {
  const row = (await publishedStorefronts()).find((s) => s.id === storefrontId && s.store_id === storeId);
  const apps = await workspaceApps();
  const site = row && parsed(row, apps);
  if (!row || !site) return null;
  const products = (await publishedProducts(apps)).filter((p) => p.storefront_id === row.id);
  return storefrontEntries(base.replace(/\/$/, ""), site, products, row.published_at);
}

/**
 * A single-product store's own sitemap at its /s/<slug> address, for Google Search Console. Empty
 * when the store is hidden from search or lives at its own domain (that domain's sitemap lists it).
 * Null when there's no such published store.
 */
export async function standaloneSitemap(storeId: string, slug: string): Promise<Entry[] | null> {
  const { data, error } = await getSupabase()
    .from("products")
    .select("id,store_id,storefront_id,kind,slug,price_amount,updated_at,page")
    .eq("store_id", storeId)
    .eq("slug", slug)
    .eq("kind", "physical")
    .eq("status", "published")
    .is("storefront_id", null)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error("Could not load the store for its sitemap");
  if (!data) return null;
  const product = data as ProductRow;
  const [apps, domains] = await Promise.all([workspaceApps(), activeDomains()]);
  if (!listed(product, apps) || current(domains).some((d) => d.product_id === product.id)) return [];
  return [{ url: new URL(productPath(product), getEnv().APP_URL).toString(), lastModified: date(product.updated_at), changeFrequency: "weekly", priority: 1 }];
}

const escapeXml = (text: string) => text.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);

/** Sitemap entries as the XML search engines read. */
export function sitemapXml(entries: Entry[]) {
  const urls = entries.map((entry) => [
    "  <url>",
    `    <loc>${escapeXml(entry.url)}</loc>`,
    ...(entry.lastModified ? [`    <lastmod>${new Date(entry.lastModified).toISOString()}</lastmod>`] : []),
    ...(entry.changeFrequency ? [`    <changefreq>${entry.changeFrequency}</changefreq>`] : []),
    ...(entry.priority !== undefined ? [`    <priority>${entry.priority}</priority>`] : []),
    "  </url>",
  ].join("\n"));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}

/** Whether a request's host is the platform itself (or one of its deployment addresses). */
export function platformHost(host: string | null | undefined) {
  if (!host) return true;
  const name = host.split(":")[0].toLowerCase();
  return [new URL(getEnv().APP_URL).hostname, process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL].includes(name);
}
