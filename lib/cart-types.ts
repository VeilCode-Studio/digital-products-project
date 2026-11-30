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
