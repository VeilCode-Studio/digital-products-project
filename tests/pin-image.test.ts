import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedPhysicalStore, seedProduct } from "./fakes";
import { PIN_STYLES } from "../lib/pinterest-shared";
import { GET } from "../app/api/pinterest/pin-image/[productId]/route";

vi.mock("@/lib/workspace-apps", async (original) => ({ ...(await original<object>()), shopperApps: async () => ["pinterest"] }));
vi.mock("@/lib/store-availability", async (original) => ({ ...(await original<object>()), storeOnline: async () => true }));

// Drawn without a photo: the layout must hold on its own, and the test needs no network.
beforeEach(() => { resetFakes(); vi.stubGlobal("fetch", async () => new Response(null, { status: 404 })); });

/** The picture is drawn while it's read, so a layout mistake only shows once the body is. */
async function draw(id: string, style: string) {
  const response = await GET(new Request(`https://delivery.example.com/api/pinterest/pin-image/${id}?style=${style}`), { params: Promise.resolve({ productId: id }) });
  expect(response.status).toBe(200);
  return Buffer.from(await response.arrayBuffer());
}

describe("Pin pictures", () => {
  it.each(PIN_STYLES)("draws the %s design for physical and digital products", async (style) => {
    seedPhysicalStore();
    seedProduct({ id: "planner-guide", slug: "planner-guide", name: "Planner guide" });
    for (const id of ["glow-lamp", "planner-guide"]) {
      const png = await draw(id, style);
      expect(png.subarray(1, 4).toString()).toBe("PNG");
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1000, 1500]);
    }
  }, 30_000);
});
