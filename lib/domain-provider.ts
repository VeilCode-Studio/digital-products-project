import { requireFeature } from "./platform-features";
import "server-only";
import { customerQuote } from "./domain-price";
import { resolveStorefront } from "./storefronts";
import { randomUUID } from "node:crypto";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { STORE_ID } from "./store-config";
import {
  assertDomainName,
  domainBranch,
  domainsEnabled,
  domainTarget,
} from "./domains";
import { domainPurchasePreview } from "./domain-rules";
import { getDeployment } from "./env";
import type { DnsRecord, DomainQuote, DomainRole, StoreDomain } from "./domain-types";
import type { SenderRecord } from "./email-automations-shared";

type ProjectDomain = {
  name: string;
  apexName: string;
  verified: boolean;
  gitBranch?: string | null;
  verification?: { type: string; domain: string; value: string }[];
};
type DomainConfig = {
  misconfigured: boolean;
  recommendedCNAME: { rank: number; value: string }[];
  recommendedIPv4: { rank: number; value: string[] }[];
};

export function domainConnectionReady() {
  return (
    domainsEnabled() &&
    !!process.env.DOMAIN_VERCEL_TOKEN &&
    !!process.env.DOMAIN_VERCEL_PROJECT_ID &&
    !!process.env.DOMAIN_VERCEL_TEAM_ID
  );
}

async function vercel<T>(
  path: string,
  method = "GET",
  body?: object,
  signal?: AbortSignal,
): Promise<T> {
  if (!domainConnectionReady())
    throw new HttpError(
      503,
      "Domain connections need to be configured for this environment.",
    );
  if (signal?.aborted)
    throw new HttpError(
      503,
      "The domain check took too long. Check its status before trying again.",
    );
  const url = new URL(path, "https://api.vercel.com");
  url.searchParams.set("teamId", process.env.DOMAIN_VERCEL_TEAM_ID!);
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.DOMAIN_VERCEL_TOKEN}`,
      "Content-Type": "application/json",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: "no-store",
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(12_000)])
      : AbortSignal.timeout(12_000),
  }).catch(() => {
    throw new HttpError(
      503,
      "The domain provider did not respond. Check status before trying again.",
    );
  });
  if (!response.ok) {
    // The merchant sees a general message; the log says which step was refused. Never the token or the reply itself.
    if (response.status === 401 || response.status === 403)
      console.error("Domain provider refused", method, url.pathname, response.status);
    if (response.status === 401)
      throw new HttpError(
        401,
        "The domain service could not authenticate. Its access token needs to be updated.",
      );
    if (response.status === 403)
      throw new HttpError(
        403,
        "The domain service does not have permission to manage this project. Check its access token permissions.",
      );
    if (response.status === 404)
      throw new HttpError(
        404,
        "The domain was not found on the configured project.",
      );
    if (response.status === 409 || response.status === 400)
      throw new HttpError(
        409,
        "This domain could not be connected. It may already belong to another project. No existing assignment was changed.",
      );
    throw new HttpError(
      503,
      "The domain provider is unavailable. Check the configuration and try again.",
    );
  }
  return response.json() as Promise<T>;
}
/**
 * Any answer over HTTPS proves a valid certificate for this address: the connection fails without one. Listing the
 * account's certificates instead needs access to the whole provider account, which a token kept to this project lacks.
 */
const securely = (hostname: string, signal: AbortSignal) =>
  fetch(`https://${hostname}/`, {
    method: "HEAD",
    redirect: "manual",
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
  });
const opensSecurely = (hostname: string, signal: AbortSignal) =>
  securely(hostname, signal).then(() => true, () => false);
/** Whether visitors still reach us at this address, whatever the DNS check says. */
async function stillReaches(hostname: string, signal: AbortSignal) {
  try {
    return (await securely(hostname, signal)).headers.has("x-vercel-id");
  } catch {
    return false;
  }
}
const project = () => encodeURIComponent(process.env.DOMAIN_VERCEL_PROJECT_ID!);

export type DomainServiceState = { ready: boolean; message: string };
/** Read-only check. Never return provider responses, credentials or project metadata to the browser. */
export async function domainServiceState(
  signal?: AbortSignal,
): Promise<DomainServiceState> {
  if (!domainsEnabled())
    return {
      ready: false,
      message: "Domain connections are not enabled for this environment.",
    };
  if (!domainConnectionReady())
    return {
      ready: false,
      message:
        "Domain connections need service configuration before a domain can be added.",
    };
  try {
    getDeployment();
    // Validate the branch before reserving a domain, too.
    domainBranch();
    const configured = await vercel<{ id?: string }>(
      `/v9/projects/${project()}`,
      "GET",
      undefined,
      signal,
    );
    if (configured.id !== process.env.DOMAIN_VERCEL_PROJECT_ID)
      return {
        ready: false,
        message:
          "The domain service returned an unexpected project. Check its configuration.",
      };
    return {
      ready: true,
      message:
        "Enter a domain you already own, then follow its DNS instructions after connecting.",
    };
  } catch (error) {
    return {
      ready: false,
      message:
        error instanceof HttpError && error.status === 404
          ? "The configured project is not accessible to the domain service. Check its configuration."
          : error instanceof HttpError
            ? error.message
            : "The domain service could not be verified right now. Please reload to check again.",
    };
  }
}

async function ownedDomain(id: unknown, storeId = STORE_ID) {
  if (!domainsEnabled())
    throw new HttpError(404, "Domain connections are not enabled.");
  if (typeof id !== "string" || !/^[a-f0-9-]{36}$/i.test(id))
    throw new HttpError(404, "Domain not found.");
  const { data, error } = await getSupabase()
    .from("store_domains")
    .select("*")
    .eq("store_id", storeId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new HttpError(503, "Could not load domain settings.");
  if (!data) throw new HttpError(404, "Domain not found.");
  return data;
}

export async function connectDomain(
  productId: unknown,
  input: unknown,
  storeId = STORE_ID,
  // "next": to replace the address the store has, which stays until the merchant switches (switchDomain).
  role: Exclude<DomainRole, "previous"> = "primary",
) {
  const signal = AbortSignal.timeout(35_000);
  if (!domainConnectionReady())
    throw new HttpError(
      503,
      "Domain connections need to be configured for this environment.",
    );
  const wholeStore =
    typeof productId === "string" &&
    (productId === "storefront" || productId.startsWith("storefront:"));
  if (wholeStore) await requireFeature("storefronts");
  const storefront = wholeStore
    ? await resolveStorefront(
        storeId,
        productId === "storefront" ? undefined : String(productId).slice(11),
        true,
      )
    : null;
  if (wholeStore && !storefront)
    throw new HttpError(
      409,
      "Save your storefront design before connecting its domain.",
    );
  const target = wholeStore ? null : await domainTarget(productId, storeId);
  const hostname = assertDomainName(input);
  const theirs = await targetDomains(storeId, { storefront_id: storefront?.id ?? null, product_id: target?.id ?? null });
  const already = theirs.find((row) => row.hostname === hostname);
  if (already?.role === "previous")
    throw new HttpError(409, `${hostname} is already one of this store's domains. Open it and choose "Use this domain again".`);
  if (role === "next" && !theirs.some((row) => (row.role ?? "primary") === "primary"))
    throw new HttpError(409, "This store has no domain to change yet. Connect one instead.");
  await assertNotAnothers(hostname, storeId);
  const branch = domainBranch();
  const service = await domainServiceState(signal);
  if (!service.ready) throw new HttpError(503, service.message);
  // Reserve first: concurrent requests cannot attach one domain to two products.
  const { data, error } = await getSupabase()
    .from("store_domains")
    .insert({
      id: randomUUID(),
      store_id: storeId,
      storefront_id: storefront?.id ?? null,
      product_id: target?.id ?? null,
      hostname,
      role,
      status: "pending",
      verification: [],
      checked_at: null,
    })
    .select("*")
    .single();
  if (error || !data)
    throw new HttpError(
      error?.code === "23505" ? 409 : 503,
      role === "next"
        ? "This domain is already in use, or this store is already changing to another one."
        : "This domain or store already has a connection. Remove the existing connection before adding another.",
    );
  // On a provider timeout keep the pending reservation for reconciliation; never force/reassign.
  await vercel<ProjectDomain>(
    `/v10/projects/${project()}/domains`,
    "POST",
    { name: hostname, ...(branch ? { gitBranch: branch } : {}) },
    signal,
  );
  return checkDomain(data.id, storeId, signal);
}

export async function checkDomain(
  id: unknown,
  storeId = STORE_ID,
  signal = AbortSignal.timeout(35_000),
) {
  const row = await ownedDomain(id, storeId);
  const branch = domainBranch();
  const path = `/v9/projects/${project()}/domains/${encodeURIComponent(row.hostname)}`;
  let assigned = await vercel<ProjectDomain>(path, "GET", undefined, signal);
  // Never activate or remove a domain attached to another environment.
  if ((assigned.gitBranch ?? null) !== branch)
    throw new HttpError(
      409,
      "This domain belongs to another deployment environment.",
    );
  if (!assigned.verified) {
    // A missing DNS challenge is an expected state. Re-read the challenges after attempting verification.
    try {
      await vercel(`${path}/verify`, "POST", undefined, signal);
    } catch (error) {
      if (!(error instanceof HttpError) || error.status !== 409) throw error;
    }
    assigned = await vercel<ProjectDomain>(path, "GET", undefined, signal);
  }
  const config = await vercel<DomainConfig>(
    `/v6/domains/${encodeURIComponent(row.hostname)}/config?projectIdOrName=${project()}`,
    "GET",
    undefined,
    signal,
  );
  const records: DnsRecord[] = (assigned.verification ?? []).map((record) => ({
    type: record.type,
    name: record.domain,
    value: record.value,
  }));
  if (row.hostname === assigned.apexName) {
    const preferred = [...(config.recommendedIPv4 ?? [])].sort(
      (a, b) => a.rank - b.rank,
    )[0];
    for (const value of preferred?.value ?? [])
      records.push({ type: "A", name: row.hostname, value });
  } else {
    const preferred = [...(config.recommendedCNAME ?? [])].sort(
      (a, b) => a.rank - b.rank,
    )[0];
    if (preferred)
      records.push({
        type: "CNAME",
        name: row.hostname,
        value: preferred.value,
      });
  }
  const dns = assigned.verified && config.misconfigured === false;
  const secure = dns && (await opensSecurely(row.hostname, signal));
  const problem = secure ? null : dns ? ("https" as const) : ("records" as const);
  // A working address isn't taken away from shoppers on one doubtful check: they must have stopped reaching it, or
  // the secure connection must have failed twice running.
  const keep =
    row.status === "active" && !secure && assigned.verified &&
    (dns ? row.problem !== "https" : await stillReaches(row.hostname, signal));
  const now = new Date().toISOString();
  const update = {
    status: secure || keep ? ("active" as const) : ("pending" as const),
    problem: keep && !dns ? null : problem,
    verification: records,
    checked_at: now,
    ...(secure && !row.connected_at ? { connected_at: now } : {}),
  };
  const { data, error } = await getSupabase()
    .from("store_domains")
    .update(update)
    .eq("store_id", storeId)
    .eq("id", row.id)
    .select("*")
    .single();
  if (error || !data)
    throw new HttpError(503, "Could not save the domain status.");
  return { ...data, dns };
}

/** Every domain of one storefront or product. */
async function targetDomains(storeId: string, of: { storefront_id?: string | null; product_id: string | null }) {
  const query = getSupabase().from("store_domains").select("*").eq("store_id", storeId);
  const { data, error } = await (of.product_id ? query.eq("product_id", of.product_id) : query.eq("storefront_id", of.storefront_id!));
  if (error) throw new HttpError(503, "Could not load domain settings.");
  return (data ?? []) as StoreDomain[];
}

/**
 * Makes one of a store's domains its address, or moves it back to its PodStore address (`to` "podstore", from any of its
 * domains). The new domain is checked again first, and the change is one database step, so there is always a working
 * address. The one it leaves is kept, and sends shoppers on (lib/domain-redirect.ts).
 */
export async function switchDomain(id: unknown, to: unknown, storeId = STORE_ID) {
  const row = await ownedDomain(id, storeId), back = to === "podstore";
  if (!row.storefront_id && !row.product_id) throw new HttpError(409, "This domain isn't linked to one store. Remove it and connect it again.");
  if (!back) {
    const checked = await checkDomain(row.id, storeId);
    if (checked.status !== "active" || checked.problem)
      throw new HttpError(409, checked.dns ? `${row.hostname} isn't secure yet, so your store hasn't moved. Try again in a few minutes.` : `${row.hostname} doesn't point at PodStore yet, so your store hasn't moved. Check its DNS records.`);
  }
  const { error } = await getSupabase().rpc("switch_store_domain", {
    p_store_id: storeId, p_storefront_id: row.storefront_id ?? null, p_product_id: row.product_id, p_to: back ? null : row.id,
  });
  if (error) throw new HttpError(503, "Your store hasn't moved. Please try again.");
  return targetDomains(storeId, row);
}

/**
 * Looks at domains again, so what merchants see is true without them asking: ones being set up or broken every
 * quarter of an hour in their first fortnight, everything else once a day.
 */
export async function recheckDomains(limit = 2) {
  if (!domainConnectionReady()) return { checked: 0 };
  const now = Date.now(), before = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const { data } = await getSupabase().from("store_domains").select("*").lt("checked_at", before(15)).order("checked_at").limit(500);
  const due = ((data ?? []) as StoreDomain[])
    .filter((row) => row.checked_at! < (row.problem === "https" || (row.status === "pending" && row.created_at > before(14 * 1440)) ? before(15) : before(1440)))
    // In no fixed order, so one that can't be checked never holds up the rest.
    .map((row) => ({ row, at: Math.random() })).sort((a, b) => a.at - b.at).slice(0, limit).map(({ row }) => row);
  const signal = AbortSignal.timeout(10_000);
  await Promise.all(due.map((row) => checkDomain(row.id, row.store_id, signal).catch((error: unknown) => console.error("Domain check failed", error instanceof Error ? error.message.slice(0, 160) : ""))));
  return { checked: due.length };
}

export async function removeDomain(id: unknown, storeId = STORE_ID) {
  const signal = AbortSignal.timeout(35_000);
  const row = await ownedDomain(id, storeId);
  const path = `/v9/projects/${project()}/domains/${encodeURIComponent(row.hostname)}`;
  // Disable routing before contacting the provider. A failed removal stays visibly pending.
  const disabled = await getSupabase()
    .from("store_domains")
    .update({ status: "pending" })
    .eq("store_id", storeId)
    .eq("id", row.id);
  if (disabled.error) throw new HttpError(503, "Could not disable the domain.");
  try {
    const assigned = await vercel<ProjectDomain>(
      path,
      "GET",
      undefined,
      signal,
    );
    if ((assigned.gitBranch ?? null) !== domainBranch())
      throw new HttpError(
        409,
        "This domain belongs to another deployment environment.",
      );
    await vercel(path, "DELETE", undefined, signal);
  } catch (error) {
    if (!(error instanceof HttpError) || error.status !== 404) throw error;
  }
  const { error } = await getSupabase()
    .from("store_domains")
    .delete()
    .eq("store_id", storeId)
    .eq("id", row.id);
  if (error)
    throw new HttpError(
      503,
      "Could not remove the domain record. Check status and try again.",
    );
}

/** A provider failure or malformed response is unknown, never evidence of an unavailable domain. */
async function registrar(
  path: string,
  body?: object,
  signal?: AbortSignal,
): Promise<Record<string, unknown> | null> {
  if (signal?.aborted) return null;
  try {
    const response = await fetch(
      `https://api.vercel.com/v1/registrar/domains/${path}`,
      {
        method: body ? "POST" : "GET",
        ...(body
          ? {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            }
          : {}),
        cache: "no-store",
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(12_000)])
          : AbortSignal.timeout(12_000),
      },
    );
    if (!response.ok) return null;
    const value: unknown = await response.json();
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function numericPrice(value: unknown): value is number {
  // Some API price strings describe errors or unsupported names; never coerce them to quotes.
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}
function validTerm(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 10
  );
}

/** At the registrar's own prices: what a merchant sees goes through customerQuote. Read-only Registrar API; no purchase endpoint or billing credential is used by this flow. */
export async function searchDomain(
  input: unknown,
  signal = AbortSignal.timeout(24_000),
): Promise<DomainQuote[]> {
  await requireFeature("domain_shopping");

  getDeployment();
  if (!domainPurchasePreview())
    throw new HttpError(
      404,
      "Domain search and purchase preview are not enabled.",
    );
  const domain = assertDomainName(input);
  const data = await registrar("search", { domains: [domain] }, signal);
  const result = Array.isArray(data?.results)
    ? data.results.find(
        (item): item is Record<string, unknown> =>
          item !== null && typeof item === "object" && item.domain === domain,
      )
    : undefined;
  const knownAvailable = result?.available === true;
  const premium =
    typeof result?.premium === "boolean" ? { premium: result.premium } : {};
  if (
    knownAvailable &&
    validTerm(result.years) &&
    numericPrice(result.price) &&
    numericPrice(result.renewalPrice)
  ) {
    return [
      {
        domain,
        available: true,
        years: result.years,
        price: result.price,
        renewalPrice: result.renewalPrice,
        ...premium,
      },
    ];
  }
  // Combined search returns false for both unavailable domains AND failed availability/price checks.
  // Ask the explicit endpoint before declaring a name unavailable (reproduced on staging for .store).
  const exact = encodeURIComponent(domain);
  if (!knownAvailable) {
    const availability = await registrar(
      `${exact}/availability`,
      undefined,
      signal,
    );
    if (availability?.available !== true)
      return [
        { domain, available: availability?.available === false ? false : null },
      ];
  }
  const price = await registrar(`${exact}/price`, undefined, signal);
  if (
    !price ||
    !validTerm(price.years) ||
    !numericPrice(price.purchasePrice) ||
    !numericPrice(price.renewalPrice)
  ) {
    return [{ domain, available: true, ...premium }];
  }
  return [
    {
      domain,
      available: true,
      years: price.years,
      price: price.purchasePrice,
      renewalPrice: price.renewalPrice,
      ...premium,
    },
  ];
}

/** What the registrar charges us to renew a domain, and for how many years. null when it can't say. */
export async function renewalCost(hostname: string): Promise<{ price: number; years: number } | null> {
  const price = await registrar(`${encodeURIComponent(assertDomainName(hostname))}/price`, undefined, AbortSignal.timeout(12_000));
  return price && validTerm(price.years) && numericPrice(price.renewalPrice) ? { price: price.renewalPrice, years: price.years } : null;
}

export async function rehearsePurchase(input: unknown, expectedPrice: unknown) {
  await requireFeature("domain_shopping");

  const quote = (await searchDomain(input)).map(customerQuote)[0];
  if (
    !quote?.available ||
    !validTerm(quote.years) ||
    !numericPrice(quote.price) ||
    !numericPrice(quote.renewalPrice)
  )
    throw new HttpError(
      409,
      "This domain cannot be quoted right now. Search again.",
    );
  if (typeof expectedPrice !== "number" || quote.price !== expectedPrice)
    throw new HttpError(
      409,
      "The registration price changed. Search again to review the latest price.",
    );
  return { simulated: true, registered: false, charged: false, quote };
}

type ZoneRecord = { name: string; type: string; value: string };
/**
 * Adds the records a sending address needs (lib/email-senders.ts) to a domain bought through PodStore. Only ever
 * adds: a record that is already there is left alone, and nothing existing is changed or removed. Website records
 * go first, and if one can't be added nothing else is: the email records would take that shop offline.
 */
export async function addDnsRecords(
  zone: string,
  records: SenderRecord[],
) {
  const path = `/domains/${encodeURIComponent(zone)}/records`;
  const existing: ZoneRecord[] = [];
  for (let until: number | null = null, page = 0; page < 20; page++) {
    const next: { records: ZoneRecord[]; pagination?: { next: number | null } } =
      await vercel(`/v5${path}?limit=100${until ? `&until=${until}` : ""}`);
    existing.push(...next.records);
    until = next.pagination?.next ?? null;
    if (!until) break;
  }
  const websiteFirst = [...records].sort((a, b) => Number(!!b.website) - Number(!!a.website));
  for (const record of websiteFirst) {
    const name = record.name.slice(0, -(zone.length + 1));
    const here = existing.filter((r) => r.name === name);
    // Anything at or below a shop's address means no catch-all covers it, so it has what it needs already.
    if (record.website && existing.some((r) => r.name === name || r.name.endsWith(`.${name}`))) continue;
    if (here.some((r) => r.type === record.type || r.type === "CNAME")) continue;
    await vercel(`/v2${path}`, "POST", {
      name,
      type: record.type,
      value: record.value,
      ttl: 3600,
      ...(record.type === "MX" ? { mxPriority: record.priority ?? 10 } : {}),
    });
  }
}

/** Domains of other workspaces, or the platform's own, share our provider account, so a subdomain of one could be attached without proof. */
async function assertNotAnothers(hostname: string, storeId: string) {
  const parts = hostname.split(".");
  const parents = parts.slice(0, -1).map((_, i) => parts.slice(i).join("."));
  const platform = [process.env.APP_URL, process.env.PRODUCTION_APP_URL]
    .filter(Boolean)
    .map((url) => new URL(url!).hostname.split(".").slice(-2).join("."));
  const db = getSupabase();
  const [bought, connected] = await Promise.all([
    db.from("domain_purchases").select("store_id, status").in("hostname", parents),
    db.from("store_domains").select("store_id").in("hostname", parents),
  ]);
  if (bought.error || connected.error)
    throw new HttpError(503, "Could not check this domain. Please try again.");
  const taken =
    (bought.data ?? []).some(
      (row) => row.store_id !== storeId && row.status === "registered",
    ) || (connected.data ?? []).some((row) => row.store_id !== storeId);
  if (taken || (storeId !== STORE_ID && parents.some((p) => platform.includes(p))))
    throw new HttpError(
      409,
      "This address is part of a domain that belongs to someone else.",
    );
}
