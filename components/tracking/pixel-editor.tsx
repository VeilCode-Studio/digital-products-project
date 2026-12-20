"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

const COPY = {
  tiktok: { title: "TikTok pixel", placeholder: "e.g. C4ABCD1234EFGH5678IJ", where: "In TikTok Ads Manager, open Tools → Events → Web events, choose your pixel and copy its ID (letters and numbers)." },
  meta: { title: "Meta pixel", placeholder: "e.g. 1234567890123456", where: "In Meta Events Manager, open Data sources, choose your pixel (dataset) and copy the number under its name." },
} as const;

/**
 * A storefront's TikTok or Meta pixel ID, edited in the drawer. A saved ID loads on every page of the storefront and
 * reports product views, items added to the bag, checkouts and purchases.
 */
export function PixelEditor({ storefrontId, channel, pixelId }: { storefrontId: string; channel: "tiktok" | "meta"; pixelId: string | null }) {
  const [value, setValue] = useState(pixelId ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const copy = COPY[channel], busy = saving || pending;

  async function save(next: string) {
    setSaving(true); setError("");
    try {
      const response = await fetch("/api/admin/tracking", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ storefrontId, channel, pixelId: next }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "The pixel couldn't be saved.");
      toast.success(next ? `${copy.title} saved` : `${copy.title} removed`);
      if (!next) setValue("");
      startTransition(() => router.refresh());
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Please try again."); }
    finally { setSaving(false); }
  }

  const helpId = `trk-help-${storefrontId}-${channel}`;
  return <form className="trk-editor" onSubmit={(event) => { event.preventDefault(); void save(value); }}>
    <label>
      <span>Pixel ID</span>
      <input value={value} onChange={(event) => setValue(event.target.value)} placeholder={copy.placeholder} autoComplete="off" spellCheck={false}
        aria-invalid={error ? true : undefined} aria-describedby={helpId} />
    </label>
    <p id={helpId} className="trk-editor-help">{copy.where}</p>
    {error && <p className="trk-editor-error" role="alert">{error}</p>}
    <div className="trk-editor-actions">
      {pixelId && <button type="button" className="button secondary small trk-remove" disabled={busy} onClick={() => void save("")}>Remove</button>}
      <button type="submit" className="button primary small" disabled={busy || !value.trim() || value.trim() === pixelId}>{busy ? "Saving…" : "Save pixel"}</button>
    </div>
  </form>;
}
