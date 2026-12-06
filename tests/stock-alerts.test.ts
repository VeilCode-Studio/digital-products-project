import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedPhysicalStore, sendBatch, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { requestStockAlert, sendStockAlerts, waitingForStock, buildStockAlertEmail } from "../lib/stock-alerts";
import { POST as alertRoute } from "../app/api/stock-alerts/route";

const BLACK = "0b5e3c3e-6f4a-4f63-9a3c-1f0d3a1e2b01";
const WHITE = "0b5e3c3e-6f4a-4f63-9a3c-1f0d3a1e2b02";
const variantRow = (id: string) => state.product_variants.find((variant) => variant.id === id)!;
const ask = (body: Record<string, unknown>) => requestStockAlert({ productId: "glow-lamp", variantId: BLACK, email: "Fan@Studio.example", ...body }, STORE_ID);

beforeEach(() => {
  resetFakes();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  seedPhysicalStore();
  variantRow(BLACK).stock = 0;
});

describe("back-in-stock requests", () => {
  it("are taken only with the app, on a sold-out option, once per address", async () => {
    await expect(ask({})).rejects.toMatchObject({ status: 404 });
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "stock_alerts" });
    await expect(ask({ email: "nope" })).rejects.toMatchObject({ status: 400 });
    await expect(ask({ variantId: WHITE })).rejects.toMatchObject({ status: 409 });
    expect(await ask({})).toEqual({ ok: true });
    expect(await ask({})).toEqual({ ok: true });
    expect(state.stock_alerts).toEqual([expect.objectContaining({ email: "fan@studio.example", variant_id: BLACK, product_id: "glow-lamp", store_id: STORE_ID, notified_at: null })]);
    // A bot filling the hidden field is answered the same way, and nothing is saved.
    expect(await ask({ email: "bot@studio.example", website: "spam" })).toEqual({ ok: true });
    expect(state.stock_alerts).toHaveLength(1);
    expect(await waitingForStock("glow-lamp", STORE_ID)).toEqual({ [BLACK]: 1 });
  });

  it("come from shoppers' pages through the public endpoint", async () => {
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "stock_alerts" });
    const response = await alertRoute(new Request("https://delivery.example.com/api/stock-alerts", {
      method: "POST", headers: { origin: "https://delivery.example.com", "Content-Type": "application/json" },
      body: JSON.stringify({ storeId: STORE_ID, productId: "glow-lamp", variantId: BLACK, email: "fan@studio.example" }),
    }));
    expect(response.status).toBe(200);
    expect(state.stock_alerts).toHaveLength(1);
  });
});

describe("back-in-stock emails", () => {
  beforeEach(async () => {
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "stock_alerts" });
    await ask({});
    await ask({ email: "second@studio.example" });
  });

  it("wait while the option is sold out", async () => {
    expect(await sendStockAlerts("glow-lamp", STORE_ID)).toBe(0);
    expect(sendBatch).not.toHaveBeenCalled();
  });

  it("go once to everyone waiting when stock is back, with a link to that option", async () => {
    variantRow(BLACK).stock = 4;
    expect(await sendStockAlerts("glow-lamp", STORE_ID)).toBe(2);
    const batch = sendBatch.mock.calls[0][0] as { to: string; subject: string; text: string }[];
    expect(batch.map((message) => message.to).sort()).toEqual(["fan@studio.example", "second@studio.example"]);
    expect(batch[0].subject).toContain("Glow Lamp is back in stock");
    expect(batch[0].text).toContain(`variant=${BLACK}`);
    expect(state.stock_alerts.every((row) => row.notified_at)).toBe(true);
    expect(await sendStockAlerts("glow-lamp", STORE_ID)).toBe(0);
    expect(sendBatch).toHaveBeenCalledTimes(1);
  });

  it("are kept for the next save when sending fails, and stop without the app", async () => {
    variantRow(BLACK).stock = 4;
    sendBatch.mockResolvedValueOnce({ data: null, error: { message: "down" } });
    expect(await sendStockAlerts("glow-lamp", STORE_ID)).toBe(0);
    expect(state.stock_alerts.every((row) => row.notified_at === null)).toBe(true);
    state.workspace_apps = [];
    expect(await sendStockAlerts("glow-lamp", STORE_ID)).toBe(0);
    expect(sendBatch).toHaveBeenCalledTimes(1);
  });

  it("say what is back, and promise nothing more", () => {
    const message = buildStockAlertEmail({ brand: "Lumora <Co>", product: "Glow Lamp", option: "Black", link: "https://shop.example/s/glow?variant=x" });
    expect(message.subject).toBe("Glow Lamp is back in stock");
    expect(message.html).toContain("Lumora &lt;Co&gt;");
    expect(message.text).toContain("We won't email this address again");
  });
});
