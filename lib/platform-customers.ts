import "server-only";
import type { User } from "@supabase/supabase-js";
import { APPS } from "./apps";
import { authClient, getOwnerId } from "./auth";
import { billingMode, workspaceBilling } from "./billing-access";
import type { WorkspaceBilling } from "./billing-plans";
import { removeDomain } from "./domain-provider";
import { getEnv } from "./env";
import { HttpError } from "./http";
import { requirePlatformAdmin } from "./platform-admin";
import { customerState, type Customer, type CustomerDetail } from "./platform-customers-shared";
import { STORE_ID } from "./store-config";
import { getStripe } from "./stripe";
import { getSupabase } from "./supabase";

// Everything behind the Customers page. A customer is a person who signed up to run a store; their
// shoppers are not listed here. The platform owner's own account is never listed, suspended or deleted.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BAN = "876000h";
const TRIAL_DAYS = 14;
const DAY = 86_400_000;

type StoreRow = { id: string; owner_user_id: string; name: string; suspended_at: string | null; suspended_reason: string | null; workspace_trial_started_at: string | null; onboarding_completed_at: string | null };
type Stats = { store_id: string; products: number; published: number; orders: number; revenue: Record<string, number>; last_order: string | null; storefronts: number; domains: number; subscribers: number };

const failed = (what: string) => new HttpError(503, `${what} could not be loaded. Please try again.`);
const clean = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

async function accounts() {
  const users: User[] = [];
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await getSupabase().auth.admin.listUsers({ page, perPage: 500 });
    if (error) throw failed("Accounts");
    users.push(...data.users);
    if (data.users.length < 500) break;
  }
  const ownerId = getOwnerId();
  return users.filter((user) => user.id !== ownerId);
}

const storeColumns = "id,owner_user_id,name,suspended_at,suspended_reason,workspace_trial_started_at,onboarding_completed_at";

function summarise(user: User, store: StoreRow | undefined, stats: Stats | undefined, billing: WorkspaceBilling | undefined, partner: boolean): Customer {
  const trialStart = Date.parse(store?.workspace_trial_started_at ?? "");
  const trialEnd = Number.isFinite(trialStart) ? new Date(trialStart + TRIAL_DAYS * DAY).toISOString() : null;
  const bannedUntil = Date.parse((user as User & { banned_until?: string }).banned_until ?? "");
  return {
    id: user.id,
    storeId: store?.id ?? null,
    email: user.email ?? "",
    storeName: store?.name ?? String(user.user_metadata?.store_name ?? ""),
    method: (user.app_metadata?.providers as string[] | undefined)?.includes("google") ? "google" : "email",
    verified: !!user.email_confirmed_at,
    createdAt: user.created_at,
    lastSignInAt: user.last_sign_in_at ?? null,
    state: customerState({
      suspended: !!store?.suspended_at || bannedUntil > Date.now(),
      verified: !!user.email_confirmed_at,
      hasStore: !!store,
      billing: billing ?? null,
      trialEnd,
    }),
    plan: billing && billing.plan !== "build" ? billing.plan : null,
    interval: billing?.interval ?? null,
    trialEnd,
    setupDone: !!store?.onboarding_completed_at,
    partner,
    products: stats?.products ?? 0,
    published: stats?.published ?? 0,
    orders: stats?.orders ?? 0,
    revenue: stats?.revenue ?? {},
    lastOrderAt: stats?.last_order ?? null,
    storefronts: stats?.storefronts ?? 0,
    domains: stats?.domains ?? 0,
    subscribers: stats?.subscribers ?? 0,
  };
}

async function directory() {
  const db = getSupabase();
  const [users, stores, stats, billing, partners] = await Promise.all([
    accounts(),
    db.from("stores").select(storeColumns),
    db.rpc("platform_customer_stats"),
    db.from("workspace_billing").select("*").eq("livemode", billingMode()),
    db.from("billing_partners").select("email"),
  ]);
  if (stores.error || stats.error || billing.error || partners.error) throw failed("Customers");
  const storeBy = new Map((stores.data as StoreRow[]).map((row) => [row.owner_user_id, row]));
  const statsBy = new Map((stats.data as Stats[]).map((row) => [row.store_id, row]));
  const billingBy = new Map((billing.data as WorkspaceBilling[]).map((row) => [row.store_id, row]));
  const partnerEmails = new Set((partners.data as { email: string }[]).map((row) => row.email));
  return users
    .map((user) => {
      const store = storeBy.get(user.id);
      return summarise(user, store, store && statsBy.get(store.id), store && billingBy.get(store.id), partnerEmails.has((user.email ?? "").toLowerCase()));
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listCustomers() {
  await requirePlatformAdmin();
  return directory();
}

/** The account and its workspace, refusing anything that belongs to the platform itself. */
async function target(id: unknown) {
  if (typeof id !== "string" || !UUID.test(id) || id === getOwnerId()) throw new HttpError(404, "Customer not found.");
  const { data, error } = await getSupabase().auth.admin.getUserById(id);
  if (error || !data.user) throw new HttpError(404, "Customer not found.");
  const stores = await getSupabase().from("stores").select(storeColumns).eq("owner_user_id", id);
  if (stores.error) throw failed("The workspace");
  const store = (stores.data as StoreRow[])[0];
  if (store?.id === STORE_ID) throw new HttpError(404, "Customer not found.");
  return { user: data.user, store };
}

export async function customerDetail(id: string): Promise<CustomerDetail> {
  await requirePlatformAdmin();
  const { user, store } = await target(id);
  const db = getSupabase(), storeId = store?.id;
  const email = (user.email ?? "").toLowerCase();
  const [all, history, partner] = await Promise.all([
    directory(),
    db.from("platform_customer_audit").select("id,action,detail,created_at").eq("customer_id", id).order("created_at", { ascending: false }).limit(40),
    db.from("billing_partners").select("email").eq("email", email).maybeSingle(),
  ]);
  const customer = all.find((row) => row.id === id);
  if (!customer) throw new HttpError(404, "Customer not found.");
  const empty = { data: [] as never[], error: null };
  const [products, orders, domains, payments, apps] = storeId
    ? await Promise.all([
        db.from("products").select("id,name,status,price_amount,currency,created_at").eq("store_id", storeId).order("created_at", { ascending: false }).limit(8),
        db.from("orders").select("id,amount_total,refunded_amount,currency,kind,fulfillment_status,created_at").eq("store_id", storeId).order("created_at", { ascending: false }).limit(8),
        db.from("store_domains").select("hostname,status").eq("store_id", storeId),
        db.from("payment_connections").select("status,livemode").eq("store_id", storeId),
        db.from("workspace_apps").select("app_key").eq("store_id", storeId),
      ])
    : [empty, empty, empty, empty, empty];
  if (history.error || partner.error || products.error || orders.error || domains.error || payments.error || apps.error) throw failed("This customer");
  const billing = storeId ? await workspaceBilling(storeId) : null;
  return {
    ...customer,
    partner: !!partner.data,
    suspendedReason: store?.suspended_reason ?? null,
    subscription: billing?.subscription_id
      ? { status: billing.status, cancelling: billing.cancel_at_period_end, url: `https://dashboard.stripe.com/${billingMode() ? "" : "test/"}subscriptions/${billing.subscription_id}` }
      : null,
    payments: payments.data ?? [],
    apps: (apps.data ?? []).map((row) => APPS[row.app_key as keyof typeof APPS]?.name ?? row.app_key),
    recentProducts: products.data ?? [],
    recentOrders: (orders.data ?? []).map((o) => ({ ...o, amount_total: o.amount_total ?? 0, currency: o.currency ?? "usd", refunded_amount: o.refunded_amount ?? null, kind: o.kind ?? null, fulfillment_status: o.fulfillment_status ?? null })),
    domainList: domains.data ?? [],
    history: history.data ?? [],
  };
}

async function record(customerId: string, action: string, actor: string, detail = "") {
  const { error } = await getSupabase().from("platform_customer_audit").insert({ customer_id: customerId, action, actor, detail: detail.slice(0, 1000) });
  if (error) console.error("Customer history not saved", error.message?.slice(0, 200));
}

/** Stops (or restarts) the customer's own charges while their account is suspended. */
async function pauseSubscription(storeId: string, paused: boolean) {
  const billing = await workspaceBilling(storeId);
  if (!billing?.subscription_id || ["canceled", "incomplete_expired"].includes(billing.status)) return false;
  try {
    await getStripe().subscriptions.update(billing.subscription_id, { pause_collection: paused ? { behavior: "void" } : "" });
    return true;
  } catch {
    throw new HttpError(502, `Stripe could not ${paused ? "pause" : "resume"} the subscription, so nothing was changed. Try again.`);
  }
}

async function ban(userId: string, on: boolean) {
  const { error } = await getSupabase().auth.admin.updateUserById(userId, { ban_duration: on ? BAN : "none" });
  if (error) throw new HttpError(503, on ? "Sign-in could not be blocked. Try again." : "Sign-in could not be restored. Try again.");
}

async function markSuspended(storeId: string, reason: string | null) {
  const { error } = await getSupabase().from("stores").update({ suspended_at: reason ? new Date().toISOString() : null, suspended_reason: reason }).eq("id", storeId);
  if (error) throw new HttpError(503, "The store could not be updated. Try again.");
}

export async function setSuspended(body: Record<string, unknown>, suspend: boolean) {
  const admin = await requirePlatformAdmin();
  const { user, store } = await target(body.id);
  const reason = clean(body.reason, 300);
  if (suspend && reason.length < 3) throw new HttpError(400, "Say why, in a few words.");
  const billed = store ? await pauseSubscription(store.id, suspend) : false;
  if (store) await markSuspended(store.id, suspend ? reason : null);
  await ban(user.id, suspend);
  await record(user.id, suspend ? "suspended" : "restored", admin.id, [reason, billed ? `Subscription charges ${suspend ? "paused" : "resumed"}.` : ""].filter(Boolean).join(" "));
  return { ok: true, message: suspend ? "Account suspended." : "Account restored." };
}

export async function extendTrial(body: Record<string, unknown>) {
  const admin = await requirePlatformAdmin();
  const { user, store } = await target(body.id);
  const days = Number(body.days);
  if (!store) throw new HttpError(400, "This person has no store yet.");
  if (!Number.isInteger(days) || days < 1 || days > 90) throw new HttpError(400, "Choose between 1 and 90 days.");
  // The trial end is 14 days after its start; extend from today if it has already passed.
  const current = Date.parse(store.workspace_trial_started_at ?? "") + TRIAL_DAYS * DAY;
  const end = Math.max(Number.isFinite(current) ? current : 0, Date.now()) + days * DAY;
  const { error } = await getSupabase().from("stores").update({ workspace_trial_started_at: new Date(end - TRIAL_DAYS * DAY).toISOString() }).eq("id", store.id);
  if (error) throw new HttpError(503, "The trial could not be extended.");
  await record(user.id, "trial_extended", admin.id, `${days} days, now ends ${new Date(end).toISOString().slice(0, 10)}.`);
  return { ok: true, message: `Trial now ends ${new Date(end).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.` };
}

export async function sendAccountEmail(body: Record<string, unknown>, kind: "password" | "verification") {
  const admin = await requirePlatformAdmin();
  const { user } = await target(body.id);
  if (!user.email) throw new HttpError(400, "This account has no email address.");
  const client = authClient(), app = getEnv().APP_URL;
  const { error } = kind === "password"
    ? await client.auth.resetPasswordForEmail(user.email, { redirectTo: `${app}/auth/reset` })
    : await client.auth.resend({ type: "signup", email: user.email, options: { emailRedirectTo: `${app}/auth/confirm` } });
  if (error) throw new HttpError(error.status === 429 ? 429 : 503, error.status === 429 ? "An email was just sent. Wait a minute." : "The email could not be sent.");
  await record(user.id, kind === "password" ? "password_reset" : "verification_resent", admin.id);
  return { ok: true, message: kind === "password" ? "Password reset email sent." : "Verification email sent." };
}

export async function setPartner(body: Record<string, unknown>) {
  const admin = await requirePlatformAdmin();
  const { user } = await target(body.id);
  const email = (user.email ?? "").toLowerCase();
  if (!email) throw new HttpError(400, "This account has no email address.");
  const on = body.on === true;
  const table = getSupabase().from("billing_partners");
  const { error } = on ? await table.upsert({ email, note: "Added from Customers" }, { onConflict: "email" }) : await table.delete().eq("email", email);
  if (error) throw new HttpError(503, "The partner price could not be changed.");
  await record(user.id, on ? "partner_on" : "partner_off", admin.id);
  return { ok: true, message: on ? "Partner price granted." : "Partner price removed." };
}

export async function addNote(body: Record<string, unknown>) {
  const admin = await requirePlatformAdmin();
  const { user } = await target(body.id);
  const note = clean(body.note, 1000);
  if (note.length < 2) throw new HttpError(400, "Write a note first.");
  await record(user.id, "note", admin.id, note);
  return { ok: true, message: "Note saved." };
}

/** Everything worth keeping about a customer, for them or for your records, before anything is removed. */
export async function exportCustomer(id: unknown) {
  const admin = await requirePlatformAdmin();
  const { user, store } = await target(id);
  const db = getSupabase();
  const tables = ["products", "product_variants", "storefronts", "orders", "subscribers", "discount_codes", "reviews"] as const;
  const data: Record<string, unknown> = {};
  if (store)
    for (const table of tables) {
      const rows: Record<string, unknown>[] = [];
      for (let from = 0; ; from += 1000) {
        const page = await db.from(table).select("*").eq("store_id", store.id).order("id").range(from, from + 999);
        if (page.error) throw failed("The export");
        rows.push(...(page.data as Record<string, unknown>[]));
        if (page.data.length < 1000) break;
      }
      // Links that let their holder download or cancel are secrets, even hashed.
      data[table] = rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => !key.endsWith("token_hash"))));
    }
  await record(user.id, "exported", admin.id);
  return {
    exportedAt: new Date().toISOString(),
    account: { id: user.id, email: user.email, createdAt: user.created_at },
    store: store ? { id: store.id, name: store.name } : null,
    ...data,
  };
}

async function storedFiles(bucket: string, folder: string): Promise<string[]> {
  const found: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await getSupabase().storage.from(bucket).list(folder, { limit: 1000, offset });
    if (error) throw new HttpError(503, "Their files could not be listed, so nothing was deleted. Try again.");
    for (const entry of data) {
      const path = `${folder}/${entry.name}`;
      // A folder has no id of its own.
      if (entry.id) found.push(path);
      else found.push(...(await storedFiles(bucket, path)));
    }
    if (data.length < 1000) return found;
  }
}

async function confirmPassword(email: string, password: unknown) {
  if (typeof password !== "string" || !password) throw new HttpError(400, "Enter your password.");
  const limit = await getSupabase().rpc("hit_rate_limit", { p_key: "customer-delete", p_limit: 5, p_window_seconds: 900 });
  if (limit.data === false) throw new HttpError(429, "Too many attempts. Wait 15 minutes.");
  const { data, error } = await authClient().auth.signInWithPassword({ email, password });
  if (error || data.user?.id !== getOwnerId()) throw new HttpError(403, "That password is not right.");
}

/**
 * Removes a customer for good. Order matters: block them, stop their charges, release their domains,
 * remove the records in one transaction, then the files and the sign-in. Anything that fails before the
 * records are removed stops the whole thing; anything after is reported so it can be cleared by hand.
 */
export async function deleteCustomer(body: Record<string, unknown>) {
  const admin = await requirePlatformAdmin();
  const { user, store } = await target(body.id);
  const email = (user.email ?? "").toLowerCase();
  if (!email || clean(body.email, 254).toLowerCase() !== email) throw new HttpError(400, "The email does not match this customer.");
  const reason = clean(body.reason, 300);
  if (reason.length < 3) throw new HttpError(400, "Say why, in a few words.");
  await confirmPassword(admin.email ?? "", body.password);

  const db = getSupabase();
  const leftovers: string[] = [];
  const env = getEnv();
  let files: { bucket: string; paths: string[] }[] = [];
  await ban(user.id, true);
  if (store) {
    await markSuspended(store.id, "Being deleted");
    files = await Promise.all(["storefront", env.SUPABASE_BUCKET].map(async (bucket) => ({ bucket, paths: await storedFiles(bucket, store.id) })));

    const billing = await db.from("workspace_billing").select("subscription_id,status").eq("store_id", store.id);
    if (billing.error) throw failed("Their subscription");
    for (const row of billing.data) {
      if (!row.subscription_id || ["canceled", "incomplete_expired"].includes(row.status)) continue;
      try {
        await getStripe().subscriptions.cancel(row.subscription_id);
      } catch (error) {
        if ((error as { code?: string }).code !== "resource_missing")
          throw new HttpError(502, "Stripe could not cancel their subscription, so nothing was deleted. Cancel it in Stripe, then try again.");
      }
    }

    const domains = await db.from("store_domains").select("id,hostname").eq("store_id", store.id);
    if (domains.error) throw failed("Their domains");
    for (const domain of domains.data)
      await removeDomain(domain.id, store.id).catch(() => leftovers.push(`Remove ${domain.hostname} from the Vercel project.`));
  }

  const removed = await db.rpc("delete_workspace", { p_user_id: user.id, p_protected_user: getOwnerId() });
  if (removed.error) {
    console.error("Workspace deletion failed", removed.error.message?.slice(0, 300));
    throw new HttpError(503, "Their records could not be deleted. They remain suspended; nothing else was removed.");
  }
  for (const { bucket, paths } of files)
    for (let from = 0; from < paths.length; from += 100) {
      const { error } = await db.storage.from(bucket).remove(paths.slice(from, from + 100));
      if (error) {
        leftovers.push(`Delete the ${store!.id} folder in the ${bucket} storage bucket.`);
        break;
      }
    }
  const account = await db.auth.admin.deleteUser(user.id);
  if (account.error) leftovers.push("Delete their sign-in account in Supabase Authentication.");
  const masked = email.replace(/^(.).*(@.*)$/, "$1***$2");
  await record(user.id, "deleted", admin.id, [`${masked}${store ? `, ${store.name}` : ""}: ${reason}`, ...leftovers].join(" "));
  return { ok: true, message: "Customer deleted.", leftovers };
}
