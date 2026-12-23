import { describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { createBrandedSession } from "@/lib/checkout-branding";

const brand = { name: "Morrow & Thread", icon: { kind: "site" as const, id: "57ecff42-3248-4d0c-b598-59e4208030fb", source: { path: null, name: "Morrow & Thread", accent: "#111111" } } };
const open = (create: ReturnType<typeof vi.fn>) =>
  createBrandedSession({ checkout: { sessions: { create } } } as unknown as Stripe, brand, { mode: "payment" }, { idempotencyKey: "k" });

describe("the shop's name on Stripe's payment page", () => {
  it("sends the shop's name and icon", async () => {
    const create = vi.fn().mockResolvedValue({ url: "x" });
    await open(create);
    expect(create.mock.calls[0][0].branding_settings).toMatchObject({ display_name: "Morrow & Thread", icon: { type: "url", url: expect.stringMatching(/^https:\/\/.+\/api\/site-icon\/site\/57ecff42[^/]+\/[0-9a-f]{12}\/192\.png$/) } });
  });
  it("still opens the checkout when Stripe refuses the branding, and passes on any other error", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const refused = { type: "StripeInvalidRequestError", message: "bad image" };
    const create = vi.fn().mockRejectedValueOnce(refused).mockResolvedValue({ url: "x" });
    await expect(open(create)).resolves.toEqual({ url: "x" });
    expect(create.mock.calls[1]).toEqual([{ mode: "payment", branding_settings: { display_name: "Morrow & Thread" } }, { idempotencyKey: "k-name" }]);
    const strict = vi.fn().mockRejectedValueOnce(refused).mockRejectedValueOnce(refused).mockResolvedValue({ url: "x" });
    await expect(open(strict)).resolves.toEqual({ url: "x" });
    expect(strict.mock.calls[2]).toEqual([{ mode: "payment" }, { idempotencyKey: "k-plain" }]);
    const down = vi.fn().mockRejectedValue(new Error("down"));
    await expect(open(down)).rejects.toThrow("down");
    expect(down).toHaveBeenCalledTimes(1);
  });
});
