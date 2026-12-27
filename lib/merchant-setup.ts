import { featureEnabled } from "./platform-features";
import {billingConfig,workspaceBilling} from './billing-access';
import {hasSellingAccess} from './billing-plans';
import "server-only";
import { getStore, listProducts } from "./catalog";
import type { CatalogProduct, Store } from "./catalog.types";
import {
  connectConfigured,
  connectEnabled,
  oauthAvailable,
  currentStripeConnection,
  stripeOnboardingCountry,
  stripeLivemode,
  accountStatus,
  refreshConnection,
} from "./payment-connections";
import { getDownloadAvailability } from "./product-files";
import { loadStoreEditor } from "./manage-stores";
import { parseStorePolicies } from "./store-policies";
import { storePageReadiness } from "./store-page";
import { productPageHref } from "./product-links";
import { storePath } from "./storefront-paths";
import { STORE_ID } from "./store-config";
import { getStripe } from "./stripe";
import { setupProduct, setupSteps, type SetupState } from "./setup-state";

export async function merchantSetup(
  storeId: string,
  knownProducts?: CatalogProduct[],
  verifyPayments = false,
): Promise<SetupState> {
  const [store, products, savedConnection, businessCountry] = await Promise.all(
    [
      getStore(storeId) as Promise<Store>,
      knownProducts
        ? Promise.resolve(knownProducts)
        : (listProducts(false, undefined, storeId) as Promise<
            CatalogProduct[]
          >),
      currentStripeConnection(storeId),
      stripeOnboardingCountry(storeId),
    ],
  );
  const connection =
    savedConnection && verifyPayments
      ? await refreshConnection(savedConnection)
      : savedConnection;
  const storefronts = await featureEnabled("storefronts"),
    availableProducts = products.filter((p) => !p.storefront_id || storefronts);
  const kind = store.onboarding_kind ?? availableProducts[0]?.kind ?? null;
  const product = setupProduct(availableProducts, kind);
  const productProblems: string[] = [],
    shippingProblems: string[] = [];
  if (!product) productProblems.push("Create your first product draft.");
  else if (product.kind === "digital") {
    if (
      !product.name.trim() ||
      !product.tagline.trim() ||
      !product.description.trim()
    )
      productProblems.push(
        "Add a product name, short description and description.",
      );
    if (!product.price_amount || product.price_amount <= 0)
      productProblems.push("Set a price for your product.");
    const availability = await getDownloadAvailability(product.storage_path);
    if (availability !== "available" || !product.download_filename)
      productProblems.push(
        availability === "unverified"
          ? "Your download could not be verified. Check the uploaded file in the product editor."
          : "Upload the PDF or ZIP your customer will receive.",
      );
  } else {
    const editor = await loadStoreEditor(product.id, storeId);
    productProblems.push(
      ...(editor.pageProblem
        ? [editor.pageProblem]
        : storePageReadiness(editor.product.page, editor.variants.some((v) => v.active && !!v.image_path))),
    );
    if (!editor.variants.some((v) => v.active && v.price_amount > 0))
      productProblems.push("Add an active variant with a price.");
    const profile = editor.profiles.find(
      (p) => p.id === editor.product.shippingProfileId,
    );
    if (!profile?.rates.some((r) => r.active && r.market === "US"))
      shippingProblems.push(
        "Choose a shipping profile with an active US delivery rate.",
      );
    if (!editor.product.brand.supportEmail && !editor.sharedSupportEmail)
      shippingProblems.push("Add your support email in the Brand tab.");
    try {
      parseStorePolicies(editor.product.policies);
    } catch {
      shippingProblems.push(
        "Complete the seller, delivery and return details in the Policies tab.",
      );
    }
  }
  if (kind === "physical" && !product)
    shippingProblems.push(
      "Create a physical product first, then set its shipping and policies.",
    );
  let paymentsReady =
    connection?.status === "connected" &&
    connection.charges_enabled &&
    connection.payouts_enabled;
  // The original shop may keep its existing platform account. Never mark that account ready without checking Stripe.
  if (storeId === STORE_ID && !connection) {
    try {
      paymentsReady =
        accountStatus(await getStripe().accounts.retrieve(null)).status ===
        "connected";
    } catch {
      paymentsReady = false;
    }
  }
  const steps = setupSteps({
    profile:
      !!store.name.trim() &&
      /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(store.support_email),
    product: !!product && productProblems.length === 0,
    physical: kind === "physical",
    shipping: !!product && shippingProblems.length === 0,
    payments: paymentsReady,
    published: product?.status === "published",
  });
  if (store.site_mode && storefronts)
    steps.splice(1, 0, {
      id: "design",
      title: "Your storefront",
      detail: "Your look, collections and navigation",
      done: !!store.site_published,
    });
  if((await billingConfig()).enabled)steps.splice(steps.findIndex(s=>s.id==='launch'),0,{id:'billing',title:'Your selling plan',detail:'Choose a plan to continue after your 14-day trial',done:hasSellingAccess(await workspaceBilling(storeId))});
  const ready = steps.every((s) => s.done);
  return {
    storefrontsEnabled: storefronts,
    assistantsEnabled: await featureEnabled("assistants"),
    store,
    kind,
    steps,
    ready,
    completed: steps.filter((s) => s.done).length,
    finished: !!store.onboarding_completed_at && ready,
    product: product
      ? {
          id: product.id,
          name: product.name,
          kind: product.kind,
          status: product.status,
          previewHref: productPageHref(product),
          editorHref: `/admin/products/${encodeURIComponent(product.id)}`,
          coverUrl: product.cover_path
            ? `/api/products/${encodeURIComponent(product.id)}/cover/${product.revision}`
            : null,
        }
      : null,
    productProblems,
    shippingProblems,
    storefrontHref:
      storefronts && store.site_published
        ? `/shops/${storeId}`
        : storePath(storeId) || "/",
    payments: {
      businessCountry,
      enabled: connectEnabled(),
      configured: connectConfigured(),
      oauthAvailable: oauthAvailable(),
      livemode: stripeLivemode(),
      legacyAccount: storeId === STORE_ID,
      connection: connection
        ? {
            accountId: connection.external_account_id,
            status: connection.status,
            country: connection.country,
            requirementsCount: connection.requirements.length,
          }
        : null,
    },
  };
}
