import type { DeliveryProduct, PhysicalSnapshot } from "./catalog.types";
export type CartSelection = {
  productId: string;
  variantId: string | null;
  quantity: number;
};
export type CartSnapshot = {
  storefrontId?: string;
  version: 1;
  requestHash: string;
  brand: string;
  supportEmail: string;
  currency: string;
  shippingAmount: number;
  physical: PhysicalSnapshot | null;
  /** Taken off the goods by a code PodStore checked (lib/bag-codes.ts), in minor units. */
  discount?: { code: string; amount: number; endsAt: string | null; /** Its Stripe promotion code, for a code that works everywhere. */ promotionId?: string };
  lines: {
    productId: string;
    variantId: string | null;
    name: string;
    label: string;
    quantity: number;
    unitAmount: number;
    image: string | null;
    digital: DeliveryProduct | null;
  }[];
};
