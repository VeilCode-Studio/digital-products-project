import "server-only";
import { getEnv } from "./env";
import { HttpError } from "./http";
import { cjBalance, cjPlatformConfigured, requestCjToken, runWithCjAccount, type CjAccount } from "./cj";
import { isAccessFailure } from "./integration-health";
import { open, seal } from "./secret-box";
import { STORE_ID } from "./store-config";
import { getSupabase } from "./supabase";

// A merchant's own CJ Dropshipping account (cj_connections). With one connected, everything PodStore asks CJ
// for that workspace uses it: search, prices, delivery quotes, and orders paid from the merchant's own wallet.
// Without one, catalogue lookups use PodStore's key, and CJ orders aren't placed from here. The platform's own
// workspace keeps the key in the environment. Keys and tokens are encrypted and never leave the server.

const PURPOSE = "cj-connection";
const REFRESH_MARGIN = 3 * 86400_000;

export type CjConnectionRow = {
  store_id: string; api_key: string; access_token: string | null; token_expires_at: string | null; key_hint: string;
  status: "connected" | "reconnect"; last_error: string | null; connected_by: string | null; connected_at: string; updated_at: string;
  /** The last balance CJ gave, in cents. */
  balance?: number | null; balance_at?: string | null;
};
type Row = CjConnectionRow;
export type CjConnection = { status: "connected" | "reconnect"; keyHint: string; connectedAt: string; lastError: string | null };

const table = () => getSupabase().from("cj_connections");
const secret = () => getEnv().SUPABASE_SERVICE_ROLE_KEY;
const now = () => new Date().toISOString();

async function load(storeId: string): Promise<Row | null> {
  const { data, error } = await table().select("*").eq("store_id", storeId).maybeSingle();
  if (error) throw new HttpError(503, "Your CJ connection couldn't be read just now. Please try again.");
  return data as Row | null;
}

/** What the merchant sees of their connection. Never the key. */
export async function cjConnection(storeId: string): Promise<CjConnection | null> {
  const row = await load(storeId);
  return row ? { status: row.status, keyHint: row.key_hint, connectedAt: row.connected_at, lastError: row.last_error } : null;
}

/** Checks the key with CJ before saving it, so a wrong one is never kept. */
export async function connectCj(storeId: string, userId: string, rawKey: unknown): Promise<CjConnection> {
  if (storeId === STORE_ID && cjPlatformConfigured()) throw new HttpError(409, "This workspace already uses PodStore's CJ account.");
  const key = typeof rawKey === "string" ? rawKey.trim() : "";
  if (!/^[\x21-\x7e]{16,300}$/.test(key)) throw new HttpError(400, "Paste the whole API key from CJ, without spaces.");
  let token: Awaited<ReturnType<typeof requestCjToken>>;
  try { token = await requestCjToken(key); }
  catch (error) {
    if (error instanceof HttpError && error.status === 502) throw new HttpError(400, "CJ didn't accept that key. In CJ, open Authorization, then API, copy the key again and check that API access is on.");
    throw error;
  }
  const { error } = await table().upsert({
    store_id: storeId, api_key: seal(key, secret(), PURPOSE), access_token: seal(token.token, secret(), PURPOSE), token_expires_at: token.expiresAt,
    key_hint: key.slice(-4), status: "connected", last_error: null, connected_by: userId, connected_at: now(), updated_at: now(),
  }, { onConflict: "store_id" });
  if (error) throw new HttpError(503, "Your CJ account couldn't be saved. Please try again.");
  return (await cjConnection(storeId))!;
}

export async function disconnectCj(storeId: string) {
  const { error } = await table().delete().eq("store_id", storeId);
  if (error) throw new HttpError(503, "Your CJ account couldn't be disconnected. Please try again.");
}

function accountFor(row: Row): CjAccount {
  let token = row.access_token, expires = row.token_expires_at;
  const failed = async (message: string) => {
    await table().update({ status: "reconnect", last_error: message.slice(0, 300), updated_at: now() }).eq("store_id", row.store_id);
  };
  return {
    id: row.store_id, failed,
    async token(fresh) {
      const saved = token && expires && Date.parse(expires) - Date.now() > REFRESH_MARGIN ? open(token, secret(), PURPOSE) : null;
      if (saved && !fresh) return saved;
      const key = open(row.api_key, secret(), PURPOSE);
      if (!key) { await failed("The saved key can't be read any more. Connect CJ again."); throw new HttpError(409, "Connect your CJ account again under Connections."); }
      try {
        const next = await requestCjToken(key);
        token = seal(next.token, secret(), PURPOSE); expires = next.expiresAt;
        await table().update({ access_token: token, token_expires_at: expires, updated_at: now() }).eq("store_id", row.store_id);
        return next.token;
      } catch (error) {
        if (isAccessFailure(error)) await failed((error as Error).message);
        throw error;
      }
    },
  };
}

/** Runs catalogue lookups with the workspace's own CJ account, or PodStore's when it has none or CJ refuses it. */
export async function withCjLookups<T>(storeId: string, work: () => Promise<T>): Promise<T> {
  if (storeId === STORE_ID) return work();
  const row = await load(storeId).catch(() => null);
  if (!row || row.status !== "connected") return work();
  try { return await runWithCjAccount(accountFor(row), work); }
  catch (error) {
    if (isAccessFailure(error) && cjPlatformConfigured()) return work();
    throw error;
  }
}

/** Whether this workspace can look products up at CJ, with its own account or PodStore's. */
export async function cjLookups(storeId: string): Promise<boolean> {
  return cjPlatformConfigured() || (await load(storeId).catch(() => null))?.status === "connected";
}

/** Whether this workspace can place CJ orders from PodStore, and why not. */
export async function cjOrdering(storeId: string): Promise<"ready" | "connect" | "reconnect"> {
  if (storeId === STORE_ID) return cjPlatformConfigured() ? "ready" : "connect";
  const row = await load(storeId).catch(() => null);
  return !row ? "connect" : row.status === "connected" ? "ready" : "reconnect";
}

/** Runs orders and wallet reads with the workspace's own account. Never falls back: another account must not pay. */
export async function withCjOrders<T>(storeId: string, work: () => Promise<T>): Promise<T> {
  if (storeId === STORE_ID) return work();
  const row = await load(storeId);
  if (!row) throw new HttpError(409, "Connect your CJ account under Connections to order from CJ here.");
  if (row.status !== "connected") throw new HttpError(409, "CJ stopped accepting your key. Connect your CJ account again under Connections.");
  return runWithCjAccount(accountFor(row), work);
}

/** Workspaces with a working CJ account of their own, the longest untouched first. */
export async function cjWorkspaces(): Promise<string[]> {
  const { data, error } = await table().select("store_id").eq("status", "connected").limit(500);
  if (error) throw new Error("Could not load CJ connections");
  return ((data ?? []) as { store_id: string }[]).map((row) => row.store_id);
}

/** Asks CJ for the merchant's balance and keeps it, so their checklist can show it without waiting for CJ. */
export async function readCjBalance(storeId: string): Promise<number> {
  const balance = await withCjOrders(storeId, cjBalance);
  if (storeId !== STORE_ID) await table().update({ balance, balance_at: now() }).eq("store_id", storeId);
  return balance;
}

/** The merchant's CJ connection and wallet for Connections, or null for the platform's own workspace. Waits a few seconds at most. */
export async function cjSummary(storeId: string, waitMs = 5000) {
  if (storeId === STORE_ID) return null;
  const connection = await cjConnection(storeId).catch(() => null);
  if (connection?.status !== "connected") return { connection, balance: null };
  const balance = await Promise.race([readCjBalance(storeId).catch(() => null), new Promise<null>((resolve) => setTimeout(() => resolve(null), waitMs))]);
  return { connection: await cjConnection(storeId).catch(() => connection), balance };
}
