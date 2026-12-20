import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes } from "./fakes";
import { STORE_ID } from "../lib/store-config";

vi.mock("../lib/cj", async (orig) => ({ ...(await orig<typeof import("../lib/cj")>()), cjConfigured: () => false }));
vi.mock("../lib/integration-health", async (orig) => ({
  ...(await orig<typeof import("../lib/integration-health")>()),
  integrationAlerts: async () => [
    { provider: "cj_wallet", status: "failing", message: "Wallet can't pay for 2 orders.", failing_since: "2026-12-19T08:00:00Z", last_failure_at: null, last_ok_at: null, alerted_at: null },
    { provider: "cj", status: "ok", message: "", failing_since: null, last_failure_at: null, last_ok_at: null, alerted_at: null },
  ],
}));
vi.mock("../lib/integration-checks", () => ({ recheckOpenAlerts: async (a: unknown) => a }));

import { supplierSummary } from "../lib/suppliers";

beforeEach(() => resetFakes());

describe("suppliers on Connections", () => {
  it("is only for PodStore's own workspace", async () => {
    expect(await supplierSummary("c0ffee00-0000-4000-8000-000000000000")).toBeNull();
  });
  it("shows failing CJ alerts and skips the wallet when CJ isn't set up", async () => {
    const summary = await supplierSummary(STORE_ID);
    expect(summary).toMatchObject({ configured: false, wallet: null });
    expect(summary!.alerts.map((a) => a.provider)).toEqual(["cj_wallet"]);
  });
});
