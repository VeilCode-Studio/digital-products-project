import type { StoreChecklist } from "@/lib/checklist-shared";

/** Saves a tick, or brings back the message to show. */
export async function callChecklist(body: Record<string, unknown>) {
  const response = await fetch("/api/admin/checklist", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .catch(() => { throw new Error("You seem to be offline. Check your connection and try again."); });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "That couldn't be saved. Please try again.");
  return data as { imported?: number };
}

/** One store's checklist, read again. */
export async function readChecklist(store: string): Promise<StoreChecklist> {
  const response = await fetch(`/api/admin/checklist?store=${encodeURIComponent(store)}`).catch(() => null);
  const data = await response?.json().catch(() => ({}));
  if (!response?.ok) throw new Error(data?.error || "Your checklist couldn't load. Check your connection and try again.");
  return data.checklist;
}
