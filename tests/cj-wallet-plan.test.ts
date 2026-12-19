import { describe, expect, it } from "vitest";
import { buildWalletPlan, estimateOrder, POSTAGE_ESTIMATE, roundUpTo5 } from "@/lib/cj-wallet-plan";

const catalog = [
  { name: "Bag", label: "Black", unitCost: 385, supplierShipping: null },
  { name: "Cleanser", label: "Default", unitCost: 33, supplierShipping: 450 },
  { name: "Serum", label: "Default", unitCost: null, supplierShipping: null },
];

describe("CJ wallet plan", () => {
  it("rounds suggestions up to $5 steps", () => {
    expect(roundUpTo5(0)).toBe(0);
    expect(roundUpTo5(1)).toBe(500);
    expect(roundUpTo5(985)).toBe(1000);
    expect(roundUpTo5(-40)).toBe(0);
  });

  it("estimates an order as product cost plus one parcel's postage", () => {
    expect(estimateOrder({ id: "o", lines: [{ unitCost: 385, supplierShipping: null, quantity: 2 }, { unitCost: 33, supplierShipping: 450, quantity: 1 }] }))
      .toBe(385 * 2 + 33 + POSTAGE_ESTIMATE);
    expect(estimateOrder({ id: "o", lines: [{ unitCost: null, supplierShipping: null, quantity: 1 }] })).toBeNull();
  });

  it("prices each costed product and averages them", () => {
    const plan = buildWalletPlan({ balance: 10_000, catalog, waiting: [] });
    expect(plan.perOrder.products.map((p) => p.total)).toEqual([385 + POSTAGE_ESTIMATE, 33 + 450]);
    expect(plan.perOrder.products[0].postageEstimated).toBe(true);
    expect(plan.perOrder.average).toBe(Math.round((385 + POSTAGE_ESTIMATE + 483) / 2));
    expect(plan.status).toBe("ok");
    expect(plan.minimumTopUp).toBe(0);
  });

  it("flags a wallet that can't pay for waiting orders and names the shortfall", () => {
    const waiting = [{ id: "a", lines: [{ unitCost: 385, supplierShipping: null, quantity: 1 }] }, { id: "b", lines: [{ unitCost: null, supplierShipping: null, quantity: 1 }] }];
    const plan = buildWalletPlan({ balance: 500, catalog, waiting });
    const average = plan.perOrder.average!;
    expect(plan.waiting).toEqual({ count: 2, estimate: 385 + POSTAGE_ESTIMATE + average, uncosted: 1 });
    expect(plan.status).toBe("short");
    expect(plan.shortfall).toBe(plan.waiting.estimate - 500);
    expect(plan.minimumTopUp).toBe(roundUpTo5(plan.shortfall));
    expect(plan.suggestions[0]).toMatchObject({ label: "Clear waiting orders", amount: roundUpTo5(plan.shortfall) });
  });

  it("warns when the balance covers fewer than three orders, and asks for one order's worth at $0", () => {
    expect(buildWalletPlan({ balance: 1500, catalog, waiting: [] }).status).toBe("low");
    const empty = buildWalletPlan({ balance: 0, catalog, waiting: [] });
    expect(empty.minimumTopUp).toBe(roundUpTo5(empty.perOrder.average!));
    expect(buildWalletPlan({ balance: null, catalog, waiting: [] })).toMatchObject({ status: "unknown", minimumTopUp: null, shortfall: 0 });
  });
});
