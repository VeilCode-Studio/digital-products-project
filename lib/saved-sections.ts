import "server-only";
import { HttpError } from "./http";
import { getSupabase } from "./supabase";
import { parseSavedSection, SiteError, type SiteSection } from "./store-site";

// A workspace's library of saved homepage blocks. Owners save a block they've styled on one storefront
// and add it to any of their storefronts; links are re-checked for each storefront (adaptSection).

export const MAX_SAVED_SECTIONS = 60;
export type SavedSection = { id: string; name: string; section: SiteSection; createdAt: string };

function readSection(value: unknown, storeId: string) {
  try {
    return parseSavedSection(value, storeId);
  } catch (error) {
    if (error instanceof SiteError) throw new HttpError(400, error.message);
    throw error;
  }
}

export async function listSavedSections(storeId: string): Promise<SavedSection[]> {
  const { data, error } = await getSupabase()
    .from("saved_sections")
    .select("id, name, section, created_at")
    .eq("store_id", storeId)
    .order("created_at", { ascending: false })
    .limit(MAX_SAVED_SECTIONS);
  if (error) throw new HttpError(503, "Your saved blocks couldn't be loaded. Please try again.");
  return (data ?? []).flatMap((row) => {
    try {
      return [{ id: row.id, name: row.name, section: parseSavedSection(row.section, storeId), createdAt: row.created_at }];
    } catch {
      // A block saved by an older version that no longer parses is left out rather than breaking the list.
      return [];
    }
  });
}

export async function saveSection(storeId: string, raw: Record<string, unknown>): Promise<SavedSection> {
  const name = typeof raw.name === "string" ? raw.name.trim().replace(/\s+/g, " ") : "";
  if (!name || name.length > 60) throw new HttpError(400, "Give the block a name of up to 60 characters.");
  const section = readSection(raw.section, storeId);
  const supabase = getSupabase();
  const { count, error: countError } = await supabase
    .from("saved_sections")
    .select("id", { count: "exact", head: true })
    .eq("store_id", storeId);
  if (countError) throw new HttpError(503, "The block couldn't be saved. Please try again.");
  if ((count ?? 0) >= MAX_SAVED_SECTIONS)
    throw new HttpError(409, `You can keep up to ${MAX_SAVED_SECTIONS} saved blocks. Remove one you no longer use first.`);
  const { data, error } = await supabase
    .from("saved_sections")
    .insert({ store_id: storeId, name, section })
    .select("id, name, section, created_at")
    .single();
  if (error || !data) throw new HttpError(503, "The block couldn't be saved. Please try again.");
  return { id: data.id, name: data.name, section, createdAt: data.created_at };
}

export async function deleteSavedSection(storeId: string, id: unknown) {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, "Choose a saved block.");
  const { error } = await getSupabase().from("saved_sections").delete().eq("store_id", storeId).eq("id", id);
  if (error) throw new HttpError(503, "The block couldn't be removed. Please try again.");
  return { id };
}
