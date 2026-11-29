"use client";
import { useState } from "react";
import { Save, Check, Store as StoreIcon } from "lucide-react";
import type { Store } from "@/lib/catalog.types";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";

export function SettingsForm({ store, onSaved, submitLabel = "Save settings" }: { store: Store; onSaved?: () => void; submitLabel?: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  return <form className="workspace-panel form-panel settings-form" onSubmit={async (event) => {
    event.preventDefault(); setPending(true); setMessage("");
    try {
      const response = await fetch("/api/admin/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.fromEntries(new FormData(event.currentTarget))) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save.");
      setFailed(false); setMessage("Your store settings are saved.");
      router.refresh();
      onSaved?.();
    } catch (error) { setFailed(true); setMessage((error as Error).message); } finally { setPending(false); }
  }}>
    <div className="settings-section-heading"><span className="settings-section-icon" aria-hidden="true"><StoreIcon size={21} strokeWidth={1.7} /></span><div><h2>The face of your studio</h2><p className="muted">These details appear on your storefront.</p></div></div>
    <div className="settings-fields">
      <label>Store name<Input name="name" defaultValue={store.name} maxLength={80} required /></label>
      <label>Headline<Input name="tagline" defaultValue={store.tagline} maxLength={160} /></label>
      <label className="settings-field-wide">Introduction<Textarea name="bio" defaultValue={store.bio} rows={4} maxLength={1000} /></label>
      <label>Support email<Input name="support_email" type="email" defaultValue={store.support_email} maxLength={254} required /></label>
      <label>Studio website <span className="optional">Optional</span><Input name="website_url" type="url" defaultValue={store.website_url ?? ""} placeholder="https://yourstudio.com" maxLength={2000} /></label>
    </div>
    <div className="settings-form-footer">{message && <p role="status" className={failed ? "form-error" : "save-success"}>{!failed && <Check size={16} />}{message}</p>}<Button type="submit" className="button primary" disabled={pending}><Save size={16} />{pending ? "Saving…" : submitLabel}</Button></div>
  </form>;
}
