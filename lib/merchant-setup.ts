import "server-only";
import { featureEnabled } from "./platform-features";
import { getStore } from "./catalog";
import type { Store } from "./catalog.types";
import { storeChecklists, verifiedChecklists } from "./checklist";
import type { StepId, StoreChecklist } from "./checklist-shared";
import {
  connectConfigured,
  connectEnabled,
  oauthAvailable,
  currentStripeConnection,
  stripeOnboardingCountry,
  stripeLivemode,
} from "./payment-connections";
import { STORE_ID } from "./store-config";
import { getSupabase } from "./supabase";
import type { PaymentSettingsProps } from "../components/payment-settings";

export type SetupState = {
  storefrontsEnabled: boolean;
  assistantsEnabled: boolean;
  store: Store;
  lists: StoreChecklist[];
  /** One of the stores is ready to take orders. */
  ready: boolean;
  finished: boolean;
  payments: PaymentSettingsProps;
};

/** A store is set up once its details, product, payments and page are done. A running free trial counts as a plan. */
export const isSetUp = (list: StoreChecklist) => list.kind !== "new" && list.kind !== "other"
  && list.steps.filter((step) => step.group === "setup").every((step) => step.status === "done" || (step.id === "plan" && !step.blocking));

/** Whether any store has all of these steps done. */
export const anyDone = (lists: StoreChecklist[], ids: StepId[]) =>
  lists.some((list) => ids.every((id) => list.steps.some((step) => step.id === id && step.status === "done")));

/** The setup guide: every store's checklist (lib/checklist.ts), with what its forms need. `verifyPayments` asks Stripe again first. */
export async function merchantSetup(storeId: string, verifyPayments = false): Promise<SetupState> {
  // First, so the payment details below are read after Stripe answered.
  const lists = verifyPayments ? await verifiedChecklists(storeId) : await storeChecklists(storeId);
  const [store, connection, businessCountry, storefrontsEnabled, assistantsEnabled] = await Promise.all([
    getStore(storeId) as Promise<Store>, currentStripeConnection(storeId), stripeOnboardingCountry(storeId),
    featureEnabled("storefronts"), featureEnabled("assistants"),
  ]);
  const ready = lists.some(isSetUp);
  return {
    storefrontsEnabled, assistantsEnabled, store, lists, ready,
    finished: !!store.onboarding_completed_at && ready,
    payments: {
      businessCountry,
      enabled: connectEnabled(),
      configured: connectConfigured(),
      oauthAvailable: oauthAvailable(),
      livemode: stripeLivemode(),
      legacyAccount: storeId === STORE_ID,
      connection: connection
        ? { accountId: connection.external_account_id, status: connection.status, country: connection.country, requirementsCount: connection.requirements.length }
        : null,
    },
  };
}

/** Remembers that setup is finished, so signing in opens Overview instead of the guide. */
export async function markSetUp(storeId: string) {
  await getSupabase().from("stores").update({ onboarding_completed_at: new Date().toISOString() }).eq("id", storeId).is("onboarding_completed_at", null);
}
