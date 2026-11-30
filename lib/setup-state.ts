import type { CatalogProduct, ProductKind, Store } from "./catalog.types";
import type { PaymentSettingsProps } from "../components/payment-settings";

export type SetupStepId =
  | "profile"
  | "design"
  | "product"
  | "shipping"
  | "payments"
  | "billing"
  | "launch";
export type SetupStep = {
  id: SetupStepId;
  title: string;
  detail: string;
  done: boolean;
};
export type SetupState = {
  storefrontsEnabled?: boolean;
  assistantsEnabled?: boolean;
  store: Store;
  kind: ProductKind | null;
  steps: SetupStep[];
  completed: number;
  ready: boolean;
  finished: boolean;
  product: {
    id: string;
    name: string;
    kind: ProductKind;
    status: "draft" | "published";
    previewHref: string;
    editorHref: string;
    coverUrl: string | null;
  } | null;
  productProblems: string[];
  shippingProblems: string[];
  storefrontHref: string;
  payments: PaymentSettingsProps;
};

/** No client-supplied ticks can make a store ready. The server supplies verified readiness facts. */
export function setupSteps(input: {
  profile: boolean;
  product: boolean;
  physical: boolean;
  shipping: boolean;
  payments: boolean;
  published: boolean;
}): SetupStep[] {
  return [
    {
      id: "profile",
      title: "Your store",
      detail: "Name, contact details and brand",
      done: input.profile,
    },
    {
      id: "product",
      title: "First product",
      detail: "Something worth sharing",
      done: input.product,
    },
    ...(input.physical
      ? [
          {
            id: "shipping" as const,
            title: "Shipping & policies",
            detail: "Delivery, returns and contact details",
            done: input.shipping,
          },
        ]
      : []),
    {
      id: "payments",
      title: "Connect payments",
      detail: "Receive sales in your Stripe account",
      done: input.payments,
    },
    {
      id: "launch",
      title: "Review & publish",
      detail: "Preview your page and make it live",
      done:
        input.profile &&
        input.product &&
        (!input.physical || input.shipping) &&
        input.payments &&
        input.published,
    },
  ];
}

export function setupProduct(
  products: CatalogProduct[],
  preferred: ProductKind | null,
) {
  const eligible = preferred
    ? products.filter((p) => p.kind === preferred)
    : products;
  return eligible.find((p) => p.status === "published") ?? eligible[0] ?? null;
}
