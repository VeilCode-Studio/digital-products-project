import { expect, it } from "vitest";
import { receiptView } from "../lib/receipt-view";
import type { CartSnapshot } from "../lib/cart-types";

const links = { days: 14, downloads: 5 };
const clip = { productId: "clip", variantId: "v1", name: "Peach Marble Claw Clip", label: "", quantity: 1, unitAmount: 1300, image: null, digital: null };
const guide = { productId: "guide", variantId: null, name: "Meal Planner", label: "Digital download", quantity: 1, unitAmount: 900, image: null, digital: { name: "Meal Planner" } };
const cart = (lines: unknown[], { sku = "CJ1", maxDays = 11 } = {}) => ({
  lines, physical: lines.some((line) => !(line as typeof guide).digital)
    ? { items: lines.filter((line) => !(line as typeof guide).digital).map(() => ({ supplierSku: sku })), shippingOptions: [{ minDays: maxDays && 5, maxDays }], processingDays: { min: 1, max: 3 } } : null,
}) as unknown as CartSnapshot;

it("tells a buyer of something shipped when it arrives, and never mentions downloads", () => {
  const view = receiptView(cart([clip]), links);
  expect(view.title).toBe("Thank you. We’re getting it ready.");
  expect(view.text).toContain("Your Peach Marble Claw Clip should arrive in 6–14 business days.");
  expect(JSON.stringify(view)).not.toMatch(/download/i);
  expect(receiptView(cart([{ ...clip, quantity: 2 }]), links).title).toContain("getting them ready");
});

it("gives no arrival time when none was promised", () => {
  expect(receiptView(cart([clip], { maxDays: 0 }), links).text).not.toContain("arrive");
});

it("says a printed product is being made", () => {
  expect(receiptView(cart([clip], { sku: "printful:4012" }), links).title).toBe("Thank you. We’re making it for you.");
});

it("tells a buyer of a download where it is, and never mentions delivery", () => {
  const view = receiptView(cart([guide]), links);
  expect(view.text).toContain("14 days, up to 5 downloads");
  expect(JSON.stringify(view)).not.toMatch(/ship|tracking|arrive|address/i);
  expect(receiptView(cart([guide, { ...guide, productId: "g2" }]), links).text).toContain("one for each item");
});

it("explains both halves of a mixed order", () => {
  const view = receiptView(cart([clip, guide]), links);
  expect(view.text).toContain("download link");
  expect(view.text).toContain("6–14 business days");
  expect(view.items.map((item) => item.how)).toEqual(["By delivery", "By email"]);
});
