import "server-only";
import { randomUUID } from "node:crypto";
import { resolve4, resolveCname, resolveMx, resolveSoa, resolveTxt } from "node:dns/promises";
import { Resend } from "resend";
import { getSupabase } from "./supabase";
import { getDeployment, getEnv } from "./env";
import { emailAllowed } from "./deployment-rules";
import { HttpError } from "./http";
import { addDnsRecords } from "./domain-provider";
import { validEmail } from "./subscribers";
import { STORE_UUID } from "./storefront-paths";
import { emailButton } from "./email-button";
import { bounceDomain, createIdentity, deleteIdentity, getIdentity, marketingState, sesConfig, SesError, type SesIdentity } from "./ses";
import { OWN_SHOP, PAUSE_TEXT, type EmailSender, type PauseReason, type SenderRecord } from "./email-automations-shared";
import type { DomainRole, StoreDomain } from "./domain-types";
import { ORDERS_EMAIL } from "./platform-email";

// Each shop's own sending address (/admin/email-sender). Marketing emails only ever leave from a verified
// subdomain of a domain the shop has connected: hello@mail.brand.com for brand.com. A subdomain keeps clear
// of the website and any mailbox already on the domain. There is no shared address to fall back on.

export type SenderShop = { id: string | null; name: string };
/** What the admin page may know about a sender: everything but its internal compartment name. */
export type SenderView = Omit<EmailSender, "tenant" | "store_id"> & { address: string };
export type DomainChoice = { id: string; hostname: string; sending: string; role: DomainRole };

export const senderAddress = (sender: Pick<EmailSender, "from_local" | "domain">) => `${sender.from_local}@${sender.domain}`;
export const senderReady = (sender: EmailSender | null | undefined): sender is EmailSender => !!sender && sender.status === "verified" && !!sender.domain_id;
export const sendingDomain = (hostname: string) => `mail.${hostname.replace(/^www\./, "")}`;
export function senderView(sender: EmailSender): SenderView {
  const view: Partial<EmailSender> = { ...sender };
  delete view.tenant; delete view.store_id;
  return { ...(view as Omit<EmailSender, "tenant" | "store_id">), address: senderAddress(sender) };
}

/** The storefront id a shop choice stands for; null for the workspace's own shop. */
export async function ownShop(raw: unknown, storeId: string): Promise<string | null> {
  if (raw === OWN_SHOP) return null;
  if (typeof raw !== "string" || !STORE_UUID.test(raw)) throw new HttpError(400, "Choose a shop.");
  const { data, error } = await getSupabase().from("storefronts").select("id").eq("id", raw).eq("store_id", storeId).is("deleted_at", null).maybeSingle();
  if (error) throw new HttpError(503, "Your shops could not be loaded.");
  if (!data) throw new HttpError(404, "That shop no longer exists.");
  return data.id;
}

export async function listSenders(storeId: string): Promise<EmailSender[]> {
  const { data, error } = await getSupabase().from("email_senders").select("*").eq("store_id", storeId);
  if (error) throw new HttpError(503, "Your sending addresses could not be loaded.");
  return (data ?? []) as EmailSender[];
}
export const findSender = async (storeId: string, storefrontId: string | null) =>
  (await listSenders(storeId)).find((sender) => sender.storefront_id === storefrontId) ?? null;

/** Connected domains by shop id ("standalone" for the workspace's own): a storefront's, or one of its products'. */
export async function shopDomains(storeId: string): Promise<Record<string, DomainChoice[]>> {
  const db = getSupabase();
  const [domains, products] = await Promise.all([
    db.from("store_domains").select("*").eq("store_id", storeId).eq("status", "active").neq("role", "next").order("created_at"),
    db.from("products").select("id, storefront_id").eq("store_id", storeId),
  ]);
  if (domains.error || products.error) throw new HttpError(503, "Your domains could not be loaded.");
  const shopOf = new Map(((products.data ?? []) as { id: string; storefront_id: string | null }[]).map((p) => [p.id, p.storefront_id ?? OWN_SHOP]));
  const result: Record<string, DomainChoice[]> = {};
  for (const domain of (domains.data ?? []) as StoreDomain[]) {
    const shop = domain.storefront_id ?? (domain.product_id ? shopOf.get(domain.product_id) : null);
    if (shop) (result[shop] ??= []).push({ id: domain.id, hostname: domain.hostname, sending: sendingDomain(domain.hostname), role: domain.role ?? "primary" });
  }
  // The store's address comes first; old ones stay, because a sender may still be on them.
  for (const choices of Object.values(result)) choices.sort((a, b) => Number(a.role === "previous") - Number(b.role === "previous"));
  return result;
}

function parseProfile(body: Record<string, unknown>) {
  const line = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
  const from_name = line(body.fromName).replace(/[<>"\\@,;:]/g, "").trim();
  const from_local = line(body.fromLocal).toLowerCase();
  const reply_to = line(body.replyTo).toLowerCase();
  const postal_address = typeof body.postalAddress === "string" ? body.postalAddress.split(/\r?\n/).map((part) => part.trim()).filter(Boolean).join("\n") : "";
  if (!from_name || from_name.length > 60) throw new HttpError(400, "Add a sender name of up to 60 characters.");
  if (!/^[a-z0-9]([a-z0-9._-]{0,38}[a-z0-9])?$/.test(from_local) || from_local.includes("..")) throw new HttpError(400, "Use letters, numbers, dots or hyphens before the @, such as hello.");
  if (!validEmail(reply_to)) throw new HttpError(400, "Add an inbox you read, so replies reach you.");
  if (postal_address.length < 10 || postal_address.length > 300) throw new HttpError(400, "Add a full postal address. Marketing emails have to show one by law.");
  return { from_name, from_local, reply_to, postal_address };
}

const unavailable = (error: unknown) => {
  if (error instanceof SesError) {
    console.error("Amazon SES", error.code, error.status);
    return new HttpError(503, error.code === "NotConfigured" ? "Email sending isn't switched on for PodStore yet. Please try again later." : "The email service didn't answer. Please try again in a minute.");
  }
  return error;
};

async function hasDmarc(domain: string) {
  const parts = domain.split(".");
  // Every parent down to the registered domain: any policy there already covers the subdomain.
  for (let i = 0; i < parts.length - 1; i++) {
    const found = await lookup(resolveTxt(`_dmarc.${parts.slice(i).join(".")}`));
    if (found?.some((txt) => /^v=DMARC1/i.test(txt.join("")))) return true;
  }
  return false;
}
/** Null when the name has no such record, or the lookup didn't answer. */
const lookup = <T,>(work: Promise<T>): Promise<T | null> =>
  Promise.race([work.catch(() => null), new Promise<null>((done) => { setTimeout(() => done(null), 4000).unref?.(); })]);

/** The records a domain needs, all under its own mail. subdomain. */
export async function buildRecords(domain: string, identity: Pick<SesIdentity, "tokens" | "zone">, region: string): Promise<SenderRecord[]> {
  return [
    ...identity.tokens.map((token) => ({ type: "CNAME", name: `${token}._domainkey.${domain}`, value: `${token}.${identity.zone}` })),
    { type: "MX", name: bounceDomain(domain), value: `feedback-smtp.${region}.amazonses.com`, priority: 10 },
    { type: "TXT", name: bounceDomain(domain), value: "v=spf1 include:amazonses.com ~all" },
    ...((await hasDmarc(domain)) ? [] : [{ type: "TXT", name: `_dmarc.${domain}`, value: "v=DMARC1; p=none;" }]),
  ];
}
const same = (a: string, b: string) => a.replace(/\.$/, "").toLowerCase() === b.replace(/\.$/, "").toLowerCase();
/** A name nobody uses beside `name`: only a catch-all record (*) can answer for it. */
const unusedBeside = (name: string) => `podstore-${randomUUID().slice(0, 8)}.${name.slice(name.indexOf(".") + 1)}`;
/** Whether a catch-all answers beside this name. Counts as yes when the lookup itself fails, since a spare record does no harm. */
const catchAllAt = (name: string) => Promise.race([
  resolve4(unusedBeside(name)).then(() => true, (error: { code?: string }) => !["ENOTFOUND", "ENODATA"].includes(error?.code ?? "")),
  new Promise<boolean>((done) => { setTimeout(() => done(true), 4000).unref?.(); }),
]);
/**
 * The website records to add before the email ones. A catch-all stops covering a name as soon as anything exists
 * at or below it, so adding mail.shop.brand.com would take a shop at shop.brand.com offline if only *.brand.com
 * keeps it online. Each such shop gets a record of its own first.
 */
export async function websiteRecords(domain: string, sites: Pick<StoreDomain, "hostname" | "verification">[]): Promise<SenderRecord[]> {
  const records = new Map<string, SenderRecord>();
  for (const name of [domain.slice(domain.indexOf(".") + 1), domain]) {
    const here = sites.filter(({ hostname }) => hostname === name || hostname.endsWith(`.${name}`));
    // A registered domain itself always exists, so no catch-all was covering it.
    if (!here.length || await lookup(resolveSoa(name)) || !(await catchAllAt(name))) continue;
    for (const { hostname, verification } of here) records.set(hostname, {
      type: "CNAME", name: hostname, website: true,
      value: verification?.find((record) => record.type === "CNAME" && record.name === hostname)?.value ?? "cname.vercel-dns.com",
    });
  }
  return [...records.values()];
}
async function connectedSites(storeId: string) {
  const { data, error } = await getSupabase().from("store_domains").select("*").eq("store_id", storeId);
  if (error) throw new HttpError(503, "Your domains could not be loaded.");
  return (data ?? []) as StoreDomain[];
}
/** Which records the internet can already see, in order. */
export async function recordsFound(records: SenderRecord[]): Promise<boolean[]> {
  const points = async (name: string, to: string) => !!(await lookup(resolveCname(name)))?.some((value) => same(value, to));
  return Promise.all(records.map(async (record) => {
    // The same answer beside it means the catch-all is replying, not a record of the shop's own.
    if (record.website) return (await points(record.name, record.value)) && !(await points(unusedBeside(record.name), record.value));
    if (record.type === "CNAME") return points(record.name, record.value);
    if (record.type === "A") return !!(await lookup(resolve4(record.name)))?.includes(record.value);
    if (record.type === "MX") return !!(await lookup(resolveMx(record.name)))?.some((mx) => same(mx.exchange, record.value));
    return !!(await lookup(resolveTxt(record.name)))?.some((txt) => txt.join("") === record.value);
  }));
}

/** The domain bought through PodStore that `domain` belongs to, whose DNS we look after; null for any other. */
async function managedZone(storeId: string, domain: string) {
  const { data } = await getSupabase().from("domain_purchases").select("hostname").eq("store_id", storeId).eq("status", "registered");
  return ((data ?? []) as { hostname: string }[]).map((row) => row.hostname).find((zone) => domain.endsWith(`.${zone}`)) ?? null;
}

async function update(sender: Pick<EmailSender, "id" | "store_id">, values: Partial<EmailSender>) {
  const { data, error } = await getSupabase().from("email_senders").update({ ...values, updated_at: new Date().toISOString() }).eq("id", sender.id).eq("store_id", sender.store_id).select("*").single();
  if (error || !data) throw new HttpError(503, "The sending address could not be saved.");
  return data as EmailSender;
}

/** Saves who a shop's emails come from, and registers its domain with the email service when it is new. */
export async function saveSender(body: Record<string, unknown>, storeId: string): Promise<EmailSender> {
  const profile = parseProfile(body);
  const storefrontId = await ownShop(body.shop, storeId);
  const choice = (await shopDomains(storeId))[storefrontId ?? OWN_SHOP]?.find((domain) => domain.id === body.domainId);
  if (!choice) throw new HttpError(409, "Choose a domain that is connected to this shop.");
  const current = await findSender(storeId, storefrontId);
  if (current?.pause_reason === "reputation" && current.domain !== choice.sending) throw new HttpError(409, PAUSE_TEXT.reputation);
  if (!sesConfig()) throw new HttpError(503, "Email sending isn't switched on for PodStore yet. Please try again later.");

  const db = getSupabase();
  const moving = !current || current.domain !== choice.sending;
  let sender: EmailSender;
  if (current) {
    if (moving && await domainTaken(choice.sending, current.id)) throw new HttpError(409, "Another shop already sends from this domain.");
    // A sender that works keeps sending from where it is until the new domain is verified (checkMove).
    if (current.status === "verified" && current.domain_id) return checkSender(await update(current, {
      ...profile, moving: !moving ? null : current.moving?.domain === choice.sending ? current.moving : { domain_id: choice.id, domain: choice.sending, records: [], auto_dns: false },
    }));
    sender = await update(current, {
      ...profile, domain_id: choice.id,
      moving: null,
      ...(moving ? { domain: choice.sending, status: "pending", pause_reason: null, paused_at: null, records: [], auto_dns: false, verified_at: null, checked_at: null } : {}),
    });
    if (moving) await deleteIdentity(current.domain);
  } else {
    const id = randomUUID();
    const { data, error } = await db.from("email_senders").insert({
      id, store_id: storeId, storefront_id: storefrontId, domain_id: choice.id, domain: choice.sending, ...profile,
      status: "pending", pause_reason: null, records: [], auto_dns: false, tenant: `podstore-${getDeployment().env}-${id}`,
    }).select("*").single();
    if (error || !data) throw new HttpError(error?.code === "23505" ? 409 : 503, error?.code === "23505" ? "Another shop already sends from this domain." : "The sending address could not be saved.");
    sender = data as EmailSender;
  }
  return checkSender(sender);
}
async function domainTaken(domain: string, except: string) {
  const { data } = await getSupabase().from("email_senders").select("id").eq("domain", domain).maybeSingle();
  return !!data && data.id !== except;
}

/** Registers a domain with the email service if needed, and adds its records where PodStore looks after the DNS. */
async function prepareDomain(at: Pick<EmailSender, "domain" | "records" | "auto_dns">, sender: Pick<EmailSender, "store_id" | "tenant">) {
  const config = sesConfig();
  let identity: SesIdentity | null, records = at.records, autoDns = at.auto_dns;
  try {
    identity = await getIdentity(at.domain);
    if (!identity || !records.length) {
      const website = await websiteRecords(at.domain, await connectedSites(sender.store_id));
      await createIdentity(at.domain, sender.tenant);
      identity = await getIdentity(at.domain);
      if (!identity || !config) throw new SesError("NotFoundException", 503, "The domain was not registered.");
      records = [...website, ...(await buildRecords(at.domain, identity, config.region))];
    }
  } catch (error) { throw unavailable(error); }
  if (!identity.verified) {
    const zone = await managedZone(sender.store_id, at.domain);
    if (zone) autoDns = await addDnsRecords(zone, records).then(() => true, () => false);
  }
  return { identity, records, autoDns };
}

/** Brings a sender up to date with the email service and its domain, and finishes a move to another one when that is ready. */
export async function checkSender(sender: EmailSender): Promise<EmailSender> {
  const current = await checkCurrent(sender);
  return current.moving ? checkMove(current) : current;
}

/**
 * A sender on its way to another domain. It changes over in one step once the new domain is verified, so emails never
 * stop. The old domain stays registered with the email service: emails already on their way still leave from it, and going back is quick.
 */
async function checkMove(sender: EmailSender): Promise<EmailSender> {
  const move = sender.moving!;
  const { data: domain } = await getSupabase().from("store_domains").select("id").eq("id", move.domain_id).eq("store_id", sender.store_id).maybeSingle();
  // The domain it was moving to has been removed.
  if (!domain) return update(sender, { moving: null });
  const { identity, records, autoDns } = await prepareDomain(move, sender);
  if (!identity.verified) return update(sender, { moving: { ...move, records, auto_dns: autoDns } });
  const now = new Date().toISOString();
  return update(sender, {
    domain_id: move.domain_id, domain: move.domain, records, auto_dns: autoDns, checked_at: now, moving: null,
    ...(sender.pause_reason === "reputation" ? {} : { status: "verified" as const, pause_reason: null, paused_at: null, verified_at: sender.verified_at ?? now }),
  });
}

/** Moves a sender between pending, verified and paused, as its domain's records say. */
async function checkCurrent(sender: EmailSender): Promise<EmailSender> {
  if (!sender.domain_id) return sender.pause_reason === "domain_removed" ? sender : pauseSender(sender, "domain_removed");
  const { identity, records, autoDns } = await prepareDomain(sender, sender);
  const now = new Date().toISOString();
  const saved = { records, auto_dns: autoDns, checked_at: now };
  // A bad reputation is only ever cleared by a person (resumeSender), whatever the records say.
  if (sender.pause_reason === "reputation") return update(sender, saved);
  if (identity.verified) return update(sender, { ...saved, status: "verified", pause_reason: null, paused_at: null, verified_at: sender.verified_at ?? now });
  if (sender.status === "verified") return pauseSender({ ...sender, ...saved }, "verification_failed", saved);
  // Coming back from a disconnected domain means proving the records again.
  return update(sender, sender.pause_reason === "domain_removed" ? { ...saved, status: "pending", pause_reason: null, paused_at: null } : saved);
}

export async function checkShopSender(shop: unknown, storeId: string) {
  const sender = await findSender(storeId, await ownShop(shop, storeId));
  if (!sender) throw new HttpError(404, "Set up a sending address first.");
  return checkSender(sender);
}

/** Stops a shop's marketing emails and tells the owner, once. */
export async function pauseSender(sender: EmailSender, reason: PauseReason, extra: Partial<EmailSender> = {}): Promise<EmailSender> {
  const now = new Date().toISOString();
  const { data } = await getSupabase().from("email_senders").update({ ...extra, status: "paused", pause_reason: reason, paused_at: now, updated_at: now })
    .eq("id", sender.id).eq("status", sender.status).select("*").maybeSingle();
  // Someone else changed it first, and they send the email.
  if (!data) return { ...sender, status: "paused", pause_reason: reason };
  await tellOwner(data as EmailSender, reason).catch((error) => console.error("Paused sender email failed", error instanceof Error ? error.message.slice(0, 160) : ""));
  return data as EmailSender;
}

/** The platform owner lifts a reputation pause after looking into it. */
export async function resumeSender(id: unknown) {
  if (typeof id !== "string" || !STORE_UUID.test(id)) throw new HttpError(400, "Choose a sending address.");
  const { data, error } = await getSupabase().from("email_senders").update({ status: "verified", pause_reason: null, paused_at: null, verified_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", id).eq("pause_reason", "reputation").select("*").maybeSingle();
  if (error) throw new HttpError(503, "The sending address could not be resumed.");
  if (!data) throw new HttpError(404, "That sending address isn't paused.");
  return data as EmailSender;
}

export type PausedSender = { id: string; address: string; shop: string; pausedAt: string | null; sent: number; bounced: number; complained: number };
/** Senders paused for bounces or complaints, for Platform controls. */
export async function pausedSenders(): Promise<PausedSender[]> {
  const { data } = await getSupabase().from("email_senders").select("*").eq("pause_reason", "reputation").order("paused_at");
  return Promise.all(((data ?? []) as EmailSender[]).map(async (sender) => ({ id: sender.id, address: senderAddress(sender), shop: sender.from_name, pausedAt: sender.paused_at, ...(await senderStats(sender)) })));
}

const WINDOW_DAYS = 14;
/** What happened to a sender's emails lately. After a resume (which resets verified_at) only newer ones count. */
export async function senderStats(sender: Pick<EmailSender, "id" | "verified_at" | "status">) {
  const recent = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString();
  const since = sender.verified_at && sender.verified_at > recent ? sender.verified_at : recent;
  const count = async (status?: "bounced" | "complained") => {
    const query = getSupabase().from("email_sends").select("id", { count: "exact", head: true }).eq("sender_id", sender.id).gte("created_at", since);
    return (await (status ? query.eq("status", status) : query)).count ?? 0;
  };
  const [sent, bounced, complained] = await Promise.all([count(), count("bounced"), count("complained")]);
  return { sent, bounced, complained };
}
/** Amazon reviews an account at 5% bounces or 0.1% complaints; a shop is stopped before it gets the platform there. */
export const reputationBad = ({ sent, bounced, complained }: { sent: number; bounced: number; complained: number }) =>
  (bounced >= 5 && bounced >= sent * 0.05) || (complained >= 2 && complained >= sent * 0.001);

export async function guardReputation(senderId: string) {
  const { data } = await getSupabase().from("email_senders").select("*").eq("id", senderId).maybeSingle();
  const sender = data as EmailSender | null;
  if (sender?.status === "verified" && reputationBad(await senderStats(sender))) await pauseSender(sender, "reputation");
}

/** Rechecks senders: new ones every run until they're verified, working ones once a day. */
export async function recheckSenders(limit = 20) {
  if (!sesConfig()) return { checked: 0 };
  const db = getSupabase(), day = new Date(Date.now() - 86_400_000).toISOString(), quarter = new Date(Date.now() - 15 * 60_000).toISOString();
  const { data } = await db.from("email_senders").select("*").order("checked_at", { ascending: true, nullsFirst: true }).limit(500);
  const due = ((data ?? []) as EmailSender[]).filter((s) =>
    s.moving ? !s.checked_at || s.checked_at < quarter
      : s.pause_reason === "domain_removed" || s.pause_reason === "reputation" ? false
      : !s.domain_id || !s.checked_at || s.checked_at < (s.status === "verified" ? day
        // A set-up nobody finished is looked at once a day after its first week.
        : Date.parse(s.created_at) > Date.now() - 7 * 86_400_000 ? quarter : day)).slice(0, limit);
  for (const sender of due) await checkSender(sender).catch((error) => console.error("Sender check failed", error instanceof Error ? error.message.slice(0, 160) : ""));
  return { checked: due.length };
}

const escape = (value: string) => value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
async function tellOwner(sender: EmailSender, reason: PauseReason) {
  const db = getSupabase(), env = getEnv(), deployment = getDeployment();
  const { data: store } = await db.from("stores").select("owner_user_id").eq("id", sender.store_id).maybeSingle();
  const email = store?.owner_user_id ? (await db.auth.admin.getUserById(store.owner_user_id)).data.user?.email : null;
  if (!email || (!deployment.production && !emailAllowed(email, deployment.emailAllowlist))) return;
  const link = new URL("/admin/email-sender", env.APP_URL).toString(), address = senderAddress(sender);
  const subject = `Marketing emails from ${sender.from_name} are paused`;
  await new Resend(env.RESEND_API_KEY).emails.send({
    from: `PodStore <${ORDERS_EMAIL}>`, to: email,
    subject: deployment.production ? subject : `[${deployment.env === "preview" ? "Preview" : "Dev"}] ${subject}`,
    text: `We paused marketing emails from ${address}.\n\n${PAUSE_TEXT[reason]}\n\nNobody misses anything: automations carry on from where they stopped. Order emails are not affected.\n\n${link}`,
    html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#171717;max-width:560px"><p>We paused marketing emails from <strong>${escape(address)}</strong>.</p><p>${escape(PAUSE_TEXT[reason])}</p><p>Automations carry on from where they stopped once sending is back on. Order emails are not affected.</p>${emailButton("Open Email senders", link)}</div>`,
  }, { signal: AbortSignal.timeout(15_000) });
}

/** Whether shops send from their own domains now. While they don't, campaigns go out the way they always have. */
export async function ownDomainSending() {
  try { return (await marketingState()).state === "live"; }
  catch (error) { throw unavailable(error); }
}
