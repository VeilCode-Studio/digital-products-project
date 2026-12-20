"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const COPY = {
  tiktok: {
    title: "TikTok pixel", placeholder: "e.g. C4ABCD1234EFGH5678IJ",
    where: "In TikTok Ads Manager, open Tools → Events → Web events, choose your pixel and copy its ID (letters and numbers).",
  },
  meta: {
    title: "Meta pixel", placeholder: "e.g. 1234567890123456",
    where: "In Meta Events Manager, open Data sources, choose your pixel (dataset) and copy the number under its name.",
  },
} as const;

/**
 * A storefront's TikTok or Meta cell on Ads tracking: shows the state and opens a small editor for the pixel ID.
 * Saved IDs load on every page of the storefront and report views, add to bag, checkout and purchases.
 */
export function PixelCell({ storefrontId, storefrontName, channel, pixelId, label, detail, state, channelName }: {
  storefrontId: string; storefrontName: string; channel: "tiktok" | "meta"; pixelId: string | null;
  label: string; detail: string; state: string; channelName: string;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(pixelId ?? "");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const [saving, setSaving] = useState(false);
  const router = useRouter();
  const copy = COPY[channel];

  async function save(next: string) {
    setSaving(true); setError("");
    try {
      const response = await fetch("/api/admin/tracking", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storefrontId, channel, pixelId: next }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "The pixel couldn't be saved.");
      setOpen(false);
      startTransition(() => router.refresh());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Please try again.");
    } finally { setSaving(false); }
  }

  const busy = saving || pending;
  return <>
    <button type="button" className={`trk-cell is-${state}`} data-channel={channelName} onClick={() => { setValue(pixelId ?? ""); setError(""); setOpen(true); }}
      aria-label={`${pixelId ? "Change" : "Add"} the ${copy.title} for ${storefrontName}`}>
      <span className="trk-dot" aria-hidden="true" />
      <span className="trk-cell-text"><span className="trk-cell-label">{label}</span><small>{detail}</small></span>
      <ArrowRight className="trk-go" size={14} aria-hidden="true" />
    </button>
    <Dialog open={open} onOpenChange={(next) => { if (!busy) setOpen(next); }}>
      <DialogContent className="trk-dialog">
        <DialogHeader>
          <DialogTitle>{copy.title} for {storefrontName}</DialogTitle>
          <DialogDescription>It loads on every page of this storefront and reports product views, items added to the bag, checkouts and purchases.</DialogDescription>
        </DialogHeader>
        <form className="trk-dialog-form" onSubmit={(event) => { event.preventDefault(); void save(value); }}>
          <label className="trk-dialog-field">
            <span>Pixel ID</span>
            <input value={value} onChange={(event) => setValue(event.target.value)} placeholder={copy.placeholder} autoComplete="off" spellCheck={false} autoFocus
              aria-invalid={error ? true : undefined} aria-describedby="trk-pixel-help" />
          </label>
          <p id="trk-pixel-help" className="trk-dialog-help">{copy.where}</p>
          {error && <p className="trk-dialog-error" role="alert">{error}</p>}
          <DialogFooter className="trk-dialog-actions">
            {pixelId && <button type="button" className="button secondary trk-remove" disabled={busy} onClick={() => void save("")}>Remove pixel</button>}
            <button type="button" className="button secondary" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="button primary" disabled={busy || !value.trim() || value.trim() === pixelId}>{busy ? "Saving…" : "Save pixel"}</button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}
