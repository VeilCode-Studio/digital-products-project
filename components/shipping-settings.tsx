"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Globe, Save } from "lucide-react";
import { deliveryAsk, deliveryTextFailed, useDeliveryText } from "@/components/delivery-text";
import type { DeliveryCorrection } from "@/lib/delivery-text";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ABROAD_COUNTRIES, COUNTRY_NAMES, type AbroadCountry, type ShippingSettings } from "@/lib/shipping-countries";

/** Store settings: the countries delivered to, and who pays the delivery there. */
export function ShippingCountriesSettings({ saved }: { saved: ShippingSettings }) {
  const router = useRouter();
  const [settings, setSettings] = useState(saved);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);

  function change(next: ShippingSettings) {
    setSettings(next);
    setMessage("");
  }
  function setCountry(code: AbroadCountry, value: { free: boolean } | null) {
    const countries = { ...settings.countries };
    if (value) countries[code] = value;
    else delete countries[code];
    change({ ...settings, countries });
  }
  const deliveryText = useDeliveryText();
  async function save(corrections?: DeliveryCorrection[]): Promise<void> {
    setPending(true);
    setMessage("");
    try {
      const response = await fetch("/api/admin/settings/shipping", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...settings, ...(corrections ? { deliveryText: { corrections } } : {}) }) });
      const data = await response.json().catch(() => ({}));
      const texts = deliveryAsk(response.status, data);
      if (texts) { const agreed = await deliveryText.ask(texts); if (agreed) await save(agreed); return; }
      if (!response.ok) throw new Error(data.error || "Unable to save.");
      setFailed(!!data.deliveryTextFailed);
      setMessage(deliveryTextFailed(data.deliveryTextFailed) || "Your shipping countries are saved.");
      router.refresh();
    } catch (error) {
      setFailed(true);
      setMessage((error as Error).message);
    } finally {
      setPending(false);
    }
  }

  return (<>
    {deliveryText.dialog}
    <form className="workspace-panel form-panel settings-form ship-settings" onSubmit={(event) => { event.preventDefault(); void save(); }} aria-labelledby="ship-heading">
      <div className="settings-section-heading">
        <span className="settings-section-icon" aria-hidden="true"><Globe size={20} strokeWidth={1.7} /></span>
        <div><h2 id="ship-heading">Where you ship</h2><p className="muted">Abroad, delivery is priced by Printful or CJ for each order, and the buyer pays it unless you make it free. Other products ship to the United States only.</p></div>
      </div>
      <ul className="ship-countries">
        <li>
          <div><strong>{COUNTRY_NAMES.US}</strong><small>Always on. Your own shipping rates apply unless you use the supplier&apos;s.</small></div>
          <label className="ship-option">
            <Switch checked={settings.usLive} onCheckedChange={(usLive) => change({ ...settings, usLive })} />
            <span>Use supplier prices</span>
          </label>
        </li>
        {ABROAD_COUNTRIES.map((code) => {
          const entry = settings.countries[code];
          return (
            <li key={code}>
              <label className="ship-country">
                <Switch checked={!!entry} onCheckedChange={(on) => setCountry(code, on ? { free: false } : null)} />
                <span><strong>{COUNTRY_NAMES[code]}</strong><small>{entry ? entry.free ? "Free to the buyer: you pay the supplier's charge." : "The buyer pays the supplier's charge." : "Not delivering here."}</small></span>
              </label>
              {entry && (
                <label className="ship-option">
                  <Switch checked={entry.free} onCheckedChange={(free) => setCountry(code, { free })} />
                  <span>Free delivery</span>
                </label>
              )}
            </li>
          );
        })}
      </ul>
      <p className="muted ship-note">Selling abroad can mean registering for tax there: the UK expects VAT from overseas sellers from the first sale. Check <Link href="/admin/tax">Sales tax and VAT</Link> before switching a country on.</p>
      <div className="settings-form-footer">
        {message && <p role="status" className={failed ? "form-error" : "save-success"}>{!failed && <Check size={16} />}{message}</p>}
        <Button type="submit" className="button primary" disabled={pending}><Save size={16} />{pending ? "Saving…" : "Save countries"}</Button>
      </div>
    </form>
  </>);
}
