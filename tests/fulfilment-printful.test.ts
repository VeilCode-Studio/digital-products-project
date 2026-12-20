import { beforeEach, describe, expect, it } from "vitest";
import { resetFakes, seedPhysicalOrder } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { printfulAttention } from "../lib/fulfillment";

beforeEach(() => resetFakes());

describe("Printful orders in the Fulfilment queue", () => {
  it("lists held and refused Printful orders, and nothing that is moving or cancelled", async () => {
    const held = seedPhysicalOrder({ printful_status: "draft" });
    const refused = seedPhysicalOrder({ printful_status: "error", printful_error: "No address", fulfillment_status: "needs_ordering" });
    seedPhysicalOrder({ printful_status: "inprocess" });
    seedPhysicalOrder({ printful_status: "failed", cancelled_at: "2026-12-19T10:00:00Z" });
    seedPhysicalOrder();
    const ids = (await printfulAttention(STORE_ID)).map((o) => o.id).sort();
    expect(ids).toEqual([held.id, refused.id].sort());
  });
});
