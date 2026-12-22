import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { getStore } from "@/lib/catalog";
import { NavSection } from "@/components/admin-nav";
import { SettingsForm } from "@/components/settings-form";
import { PaymentSettings } from "@/components/payment-settings";
import { TaxSettings } from "@/components/tax-settings";
import { ShippingCountriesSettings } from "@/components/shipping-settings";
import { parseShippingSettings } from "@/lib/shipping-countries";
import { storeTaxContext, stripeTaxSetup } from "@/lib/tax";
import { connectEnabled, connectConfigured, oauthAvailable, currentStripeConnection, stripeOnboardingCountry, stripeLivemode } from "@/lib/payment-connections";
import { STORE_ID } from "@/lib/store-config";
import { suggestedStripeCountry } from "@/lib/stripe-countries";
import { headers } from "next/headers";
import Link from "next/link";
import { SlidersHorizontal } from "lucide-react";
import "../../settings.css";

export const dynamic = "force-dynamic";
export default async function Settings({ searchParams }: { searchParams: Promise<{ payment?: string }> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const [store, connection, params, businessCountry] = await Promise.all([getStore(storeId), currentStripeConnection(storeId), searchParams, stripeOnboardingCountry(storeId)]);
  const taxContext = await storeTaxContext(storeId);
  const taxSetup = taxContext ? await stripeTaxSetup(taxContext) : null;
  const result = ["connected", "restricted", "cancelled", "failed"].includes(params.payment ?? "") ? params.payment : undefined;
  return <><NavSection href="/admin/settings" /><div className="settings-page"><div className="admin-page-heading settings-heading"><div><span className="eyebrow">MAKE YOURSELF AT HOME</span><h1>Store settings</h1><p>A few details that make this space yours.</p></div><span className="settings-heading-icon" aria-hidden="true"><SlidersHorizontal size={26} strokeWidth={1.6} /></span></div>{storeId !== STORE_ID && !store.onboarding_completed_at && <Link href="/admin/setup?step=payments" className="text-link">Continue your store setup ?</Link>}<SettingsForm store={store} />{/* Absent until the database has the column, when there is nowhere to save the choice. */}{store.shipping_settings !== undefined && <ShippingCountriesSettings saved={parseShippingSettings(store.shipping_settings)} />}<PaymentSettings businessCountry={businessCountry} suggestedCountry={suggestedStripeCountry((await headers()).get("x-vercel-ip-country"))} legacyAccount={storeId === STORE_ID} enabled={connectEnabled()} configured={connectConfigured()} oauthAvailable={oauthAvailable()} livemode={stripeLivemode()} connection={connection ? { accountId: connection.external_account_id, status: connection.status, country: connection.country, requirementsCount: connection.requirements.length } : null} result={result} /><TaxSettings collect={store.collect_tax === true} stripe={taxContext && taxSetup ? { ready: taxSetup.ready, missing: taxSetup.missing, livemode: taxContext.livemode, storedPrices: taxSetup.defaultBehavior !== null } : null} /></div></>;
}
