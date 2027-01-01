import { beforeEach, vi } from "vitest";
import { fakeSupabaseKey } from "./env";

// Downloads use undici's fetch with a checked-address agent (lib/mcp/files.ts). Tests stub the global
// fetch, so route undici's through it; tests/download-safety.test.ts covers the agent's lookup itself.
vi.mock("undici", async (original) => ({
  ...(await original<typeof import("undici")>()),
  fetch: (input: unknown, init?: Record<string, unknown>) => globalThis.fetch(input as RequestInfo, init as RequestInit),
}));

vi.mock("stripe", async () => {
  const fakes = await import("./fakes");
  return {
    default: class {
      customers={create:fakes.billingCustomersCreate};
      subscriptions={retrieve:fakes.billingSubscriptionsRetrieve};
      billingPortal={sessions:{create:fakes.billingPortalCreate}};
      charges={retrieve:fakes.billingChargesRetrieve};
      v2 = {
        core: {
          accounts: {
            create: fakes.accountsV2Create,
            retrieve: fakes.accountsV2Retrieve,
          },
          accountLinks: { create: fakes.accountLinksCreate },
        },
      };
      parseEventNotification = fakes.parseEventNotification;
      webhooks = { constructEvent: fakes.constructEvent };
      products = {
        retrieve: fakes.productsRetrieve,
        create: fakes.productsCreate,
        update: fakes.productsUpdate,
      };
      prices = { retrieve: fakes.pricesRetrieve, create: fakes.pricesCreate };
      checkout = {
        sessions: {
          create: fakes.sessionsCreate,
          retrieve: fakes.sessionsRetrieve,
          listLineItems: fakes.sessionsListLineItems,
          expire:fakes.billingSessionsExpire,
        },
      };
      shippingRates = { retrieve: fakes.shippingRatesRetrieve };
      tax = { settings: { retrieve: fakes.taxSettingsRetrieve, update: fakes.taxSettingsUpdate }, registrations: { list: fakes.taxRegistrationsList, create: fakes.taxRegistrationsCreate, update: fakes.taxRegistrationsUpdate } };
      refunds = {
        create: fakes.refundsCreate,
        retrieve: fakes.refundsRetrieve,
        list: fakes.refundsList,
      };
      paymentIntents = { retrieve: fakes.intentsRetrieve, capture: fakes.intentsCapture, cancel: fakes.intentsCancel };
      accounts = { retrieve: fakes.accountsRetrieve };
      coupons = { create: fakes.couponsCreate };
      promotionCodes = {
        create: fakes.promotionCodesCreate,
        update: fakes.promotionCodesUpdate,
        retrieve: fakes.promotionCodesRetrieve,
      };
      oauth = {
        authorizeUrl: fakes.oauthAuthorizeUrl,
        token: fakes.oauthToken,
        deauthorize: fakes.oauthDeauthorize,
      };
    },
  };
});
vi.mock("@supabase/supabase-js", async () => {
  const { supabase } = await import("./fakes");
  return { createClient: vi.fn(() => supabase) };
});
vi.mock("resend", async () => {
  const { sendEmail, sendBatch } = await import("./fakes");
  return {
    Resend: class {
      emails = { send: sendEmail };
      batch = { send: sendBatch };
    },
  };
});
// next/font only works inside the Next compiler, so pages that load a font get a stand-in class name.
vi.mock("next/font/google", () => ({
  Mona_Sans: () => ({
    className: "font-mona",
    variable: "font-mona",
    style: { fontFamily: "Mona Sans" },
  }),
  ...Object.fromEntries(
    [
      "Inter",
      "Space_Grotesk",
      "Fraunces",
      "Bricolage_Grotesque",
      "Manrope",
      "Plus_Jakarta_Sans",
      "Playfair_Display",
      "Cormorant_Garamond",
      "DM_Serif_Display",
      "Syne",
      "Outfit",
      "DM_Sans",
      "Lora",
    ].map((name) => [
      name,
      () => ({ className: name, variable: name, style: { fontFamily: name } }),
    ]),
  ),
}));

beforeEach(async () => {
  (await import("../lib/platform-features")).clearFeatureCache();
  // Default: a production deployment on Vercel that is still in Stripe test mode.
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("DEPLOYMENT_ENV", "production");
  vi.stubEnv("ALLOW_TEST_PAYMENTS_IN_PRODUCTION", "true");
  vi.stubEnv("EMAIL_ALLOWLIST", "");
  vi.stubEnv("APP_URL", "https://delivery.example.com");
  vi.stubEnv("PRODUCTION_APP_URL", "https://delivery.example.com");
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_example");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_example");
  vi.stubEnv("STRIPE_PAYMENT_LINK_ID_L2K", "plink_l2k");
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("PRODUCTION_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", fakeSupabaseKey("service_role"));
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_example");
  vi.stubEnv("SUPABASE_BUCKET", "products");
  vi.stubEnv("RESEND_API_KEY", "re_example");
  vi.stubEnv(
    "L2K_TEMPLATES_URL",
    "https://drive.google.com/drive/folders/templates",
  );
  vi.stubEnv("ADMIN_SECRET", "a-long-test-admin-secret");
  vi.stubEnv("OWNER_USER_ID", "975ac870-5ab8-43a5-9d70-c051c42fc61f");
  vi.stubEnv("WORKSPACE_ONBOARDING_ENABLED", "false");
  vi.stubEnv("WORKSPACE_ONBOARDING_PRODUCTION_ENABLED", "false");
  vi.stubEnv("STRIPE_CONNECT_ENABLED", "false");
  vi.stubEnv("STRIPE_CONNECT_V2_WEBHOOK_SECRET", "whsec_v2connected");
  vi.stubEnv("STRIPE_CONNECT_WEBHOOK_SECRET", "whsec_connected");
  vi.stubEnv("STRIPE_CONNECT_CLIENT_ID", "ca_testclientid1234567890");
});
