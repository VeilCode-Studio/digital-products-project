import "server-only";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { OLD_TICKS, SKIPPABLE, TICKABLE, type StepId } from "./checklist-shared";

// The few checklist steps a merchant ticks or skips themselves, kept on their account (checklist_ticks).

type State = "done" | "skipped";
type Row = { store_id: string; scope: string; item: string; state: State };
const table = () => getSupabase().from("checklist_ticks");

/** Reads the workspace's ticks. One made for every store (scope "") counts on each of them. */
export async function loadTicks(storeId: string) {
  const { data, error } = await table().select("*").eq("store_id", storeId);
  if (error) throw new HttpError(503, "Your checklist couldn't be loaded. Please try again.");
  const rows = new Map(((data ?? []) as Row[]).map((row) => [`${row.scope}|${row.item}`, row.state]));
  return { state: (scope: string, item: string): State | null => rows.get(`${scope}|${item}`) ?? (scope === "platform" ? null : rows.get(`|${item}`) ?? null) };
}
export type Ticks = Awaited<ReturnType<typeof loadTicks>>;

async function write(storeId: string, userId: string, scope: string, item: string, state: State | null) {
  const { error } = state
    ? await table().upsert({ store_id: storeId, scope, item, state, ticked_by: userId, ticked_at: new Date().toISOString() }, { onConflict: "store_id,scope,item" })
    : await table().delete().eq("store_id", storeId).eq("scope", scope).eq("item", item);
  if (error) throw new HttpError(503, "That couldn't be saved. Please try again.");
}

/** Ticks, skips or reopens a step on one of the workspace's own stores. Steps worked out from real data can't be set. */
export async function setTick(storeId: string, userId: string, input: { scope: unknown; item: unknown; on: unknown }) {
  const item = input.item as StepId, state: State | null = TICKABLE.includes(item) ? "done" : SKIPPABLE.includes(item) ? "skipped" : null;
  if (!state || typeof input.on !== "boolean") throw new HttpError(400, "PodStore works that step out by itself.");
  const scope = typeof input.scope === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(input.scope) ? input.scope : "";
  const db = getSupabase();
  const owned = scope ? await Promise.all([
    /^[0-9a-f-]{36}$/i.test(scope) ? db.from("storefronts").select("id").eq("store_id", storeId).eq("id", scope).is("deleted_at", null).maybeSingle() : { data: null, error: null },
    db.from("products").select("id").eq("store_id", storeId).eq("id", scope).is("deleted_at", null).maybeSingle(),
  ]) : [];
  if (owned.some((result) => result.error)) throw new HttpError(503, "That couldn't be saved. Please try again.");
  if (!owned.some((result) => result.data)) throw new HttpError(404, "That store no longer exists.");
  // Reopening one ticked for every store reopens it everywhere: there is no way to tell which was meant.
  if (!input.on) await write(storeId, userId, "", item, null);
  await write(storeId, userId, scope, item, input.on ? state : null);
}

/** Ticks one of PodStore's own hosting tasks. Callers check for the platform owner. */
export async function setPlatformTick(storeId: string, userId: string, item: string, on: boolean) {
  await write(storeId, userId, "platform", item, on ? "done" : null);
}

/** Brings over what was ticked on the old go-live page, which only that browser remembered. */
export async function importOldTicks(storeId: string, userId: string, saved: unknown) {
  const ticks = saved && typeof saved === "object" ? saved as Record<string, unknown> : {};
  const found = Object.entries(OLD_TICKS).filter(([key]) => ticks[key] === true);
  for (const [, { scope, item }] of found) await write(storeId, userId, scope, item, "done");
  return found.length;
}
