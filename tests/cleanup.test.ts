import { beforeEach, describe, expect, it } from "vitest";
import { resetFakes, state } from "./fakes";
import { cleanupStaleRecords, forgetVisits } from "../lib/cleanup";

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

beforeEach(() => resetFakes());

describe("daily cleanup", () => {
  it("removes only stale counts, unpaid reservations and never-used assistant apps", async () => {
    state.rate_limits.push(
      { key: "checkout:old", window_start: ago(2), hits: 3 },
      { key: "checkout:new", window_start: ago(0.01), hits: 1 },
    );
    state.gift_cards.push(
      { id: "g-stale", status: "pending", created_at: ago(3) },
      { id: "g-fresh", status: "pending", created_at: ago(0.5) },
      { id: "g-paid", status: "active", created_at: ago(90) },
      { id: "g-spent", status: "used", created_at: ago(90) },
      { id: "g-owner", status: "disabled", created_at: ago(90) },
    );
    state.mcp_clients.push(
      { client_id: "unused-old", created_at: ago(40) },
      { client_id: "used-old", created_at: ago(40) },
      { client_id: "revoked-old", created_at: ago(40) },
      { client_id: "unused-new", created_at: ago(5) },
    );
    state.mcp_connections.push(
      { id: "c1", client_id: "used-old", revoked_at: null },
      { id: "c2", client_id: "revoked-old", revoked_at: ago(10) },
    );

    expect(await cleanupStaleRecords()).toEqual({ rateLimits: 1, giftCardReservations: 1, oauthClients: 1 });
    expect(state.rate_limits.map((r) => r.key)).toEqual(["checkout:new"]);
    expect(state.gift_cards.map((c) => c.id)).toEqual(["g-fresh", "g-paid", "g-spent", "g-owner"]);
    expect(state.mcp_clients.map((c) => c.client_id)).toEqual(["used-old", "revoked-old", "unused-new"]);
    expect(state.mcp_connections).toHaveLength(2);
  });

  it("forgets visit ids well inside the 7 days the privacy pages promise", async () => {
    state.store_visits.push({ id: "old", created_at: ago(5.1) }, { id: "recent", created_at: ago(4.9) });
    expect(await forgetVisits()).toEqual({ forgotten: 1 });
    expect(state.store_visits.map((v) => v.id)).toEqual(["recent"]);
  });

  it("does nothing when there's nothing stale", async () => {
    expect(await cleanupStaleRecords()).toEqual({ rateLimits: 0, giftCardReservations: 0, oauthClients: 0 });
  });

  it("reports a failure instead of half-cleaning silently", async () => {
    state.dbError = true;
    await expect(cleanupStaleRecords()).rejects.toThrow("cleanup failed");
  });
});
