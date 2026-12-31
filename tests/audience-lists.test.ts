import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedOrder, seedProduct, seedStorefront, sendBatch, state } from "./fakes";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (task: () => unknown) => { void task(); } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: vi.fn(), delete: vi.fn() }) }));

import { POST as campaignsRoute } from "../app/api/admin/campaigns/route";
import { audienceSummary, parseCampaign } from "../lib/campaigns";
import { audienceCount, brandCount, describeAudience, listCount, overlapCount, parseAudience } from "../lib/audience-lists";
import { subscribeNewsletter } from "../lib/subscribers";
import { starterSite } from "../lib/store-site";
import { STORE_ID } from "../lib/store-config";

const ORIGIN = "https://delivery.example.com";
const campaigns = (body: unknown) =>
  campaignsRoute(new Request(`${ORIGIN}/api/admin/campaigns`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }));

function subscriber(email: string, overrides: Record<string, unknown> = {}) {
  const row = { id: randomUUID(), store_id: STORE_ID, email, marketing_consent: true, unsubscribed_at: null, source: "manual", gift_product_id: null, storefront_id: null,
    unsubscribe_token: `tok${randomUUID().replace(/-/g, "")}`, created_at: new Date().toISOString(), ...overrides };
  state.subscribers.push(row);
  return row;
}

/** A workspace with a digital gift, a shipped-products storefront, and people tied to each in different ways. */
function workspace() {
  const guide = seedProduct({ id: "guide", slug: "guide", name: "Guide" });
  const shop = seedStorefront(starterSite("Morrow", "catalog"), STORE_ID, true);
  const bag = seedProduct({ id: "bag", slug: "bag", name: "Tote", kind: "physical", storefront_id: shop.id });
  subscriber("alice@example.com", { source: "free-download", gift_product_id: guide.id });
  subscriber("bob@example.com", { source: "newsletter", storefront_id: shop.id });
  subscriber("carol@example.com", { source: "newsletter" });
  subscriber("dave@example.com");
  subscriber("eve@example.com", { source: "newsletter" });
  subscriber("frank@example.com", { marketing_consent: false });
  // Carol bought a shipped product, then a guide in a mixed bag: she's on both lists, once.
  seedOrder({ email: "carol@example.com", kind: "physical", product_id: bag.id });
  seedOrder({ email: "Carol@Example.com", product_id: guide.id, cart_snapshot: { version: 1, requestHash: "x", brand: "Morrow", supportEmail: "", currency: "usd", shippingAmount: 0, physical: null,
    lines: [{ productId: guide.id, variantId: null, name: "Guide", label: "", quantity: 1, unitAmount: 900, image: null, digital: {} as never }] } });
  // Eve left a tote in her bag and asked for a reminder; Frank bought but never agreed to marketing.
  state.checkouts.push({ id: randomUUID(), store_id: STORE_ID, product_id: bag.id, kind: "physical", reminder_email: "eve@example.com", created_at: new Date().toISOString() } as never);
  seedOrder({ email: "frank@example.com", kind: "physical", product_id: bag.id });
  return { shop };
}

beforeEach(() => {
  resetFakes();
  jar.clear();
  jar.set("veilcode_owner", "owner-token");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

/** People get one marketing email a day from a shop, so a second campaign waits until tomorrow. */
const nextDay = () => state.email_sends.forEach((e) => { e.created_at = new Date(Date.parse(String(e.created_at)) - 25 * 3_600_000).toISOString(); });

describe("choosing an audience", () => {
  it("treats every list without a buyers filter as everyone, and refuses an empty or unknown choice", () => {
    expect(parseAudience(null)).toBeNull();
    expect(parseAudience({ lists: ["other", "digital", "physical"] })).toBeNull();
    expect(parseAudience({ lists: ["physical", "digital"], buyersOnly: true })).toEqual({ lists: ["digital", "physical"], buyersOnly: true });
    expect(() => parseAudience({ lists: [] })).toThrow("at least one list");
    expect(() => parseAudience({ lists: ["vip"] })).toThrow();
    expect(() => parseCampaign({ subject: "Hi", body: "x", audience: { lists: [] } })).toThrow("at least one list");
    expect(describeAudience(null)).toBe("Everyone");
    expect(describeAudience({ lists: ["digital", "physical"], buyersOnly: true })).toBe("Digital + physical, buyers only");
    const brand = randomUUID();
    expect(parseAudience({ lists: ["digital", "physical", "other"], brands: [brand.toUpperCase(), brand] })).toEqual({ lists: ["digital", "physical", "other"], buyersOnly: false, brands: [brand] });
    expect(() => parseAudience({ lists: ["digital"], brands: ["../other-workspace"] })).toThrow("brands");
    expect(describeAudience({ lists: ["physical"], buyersOnly: false, brands: [brand, "standalone"] }, [{ id: brand, name: "Morrow" }])).toBe("Morrow, Standalone products: physical");
  });
});

describe("email lists", () => {
  it("sorts subscribers by how they signed up and what they bought or bagged, counting anyone on both once", async () => {
    workspace();
    const summary = await audienceSummary(STORE_ID);
    expect(summary.total).toBe(5);
    expect(listCount(summary, "digital")).toBe(2); // alice, carol
    expect(listCount(summary, "physical")).toBe(3); // bob, carol, eve
    expect(listCount(summary, "other")).toBe(1); // dave
    expect(overlapCount(summary)).toBe(1);
    expect(audienceCount(summary, { lists: ["digital", "physical"], buyersOnly: false })).toBe(4);
    expect(audienceCount(summary, { lists: ["physical"], buyersOnly: true })).toBe(1);
  });

  it("sends a campaign only to the lists it was written for", async () => {
    workspace();
    const { campaign } = await (await campaigns({ action: "save", subject: "New guide", body: "It's out.", audience: { lists: ["digital"] } })).json();
    expect(campaign.audience).toEqual({ lists: ["digital"], buyersOnly: false });
    expect(await (await campaigns({ action: "send", id: campaign.id })).json()).toMatchObject({ sentNow: 2, remaining: 0 });
    const batch = sendBatch.mock.calls[0][0] as { to: string }[];
    expect(batch.map((m) => m.to).sort()).toEqual(["alice@example.com", "carol@example.com"]);
    expect(state.email_campaigns[0]).toMatchObject({ recipients: 2, sent_count: 2 });

    nextDay();
    const buyers = await (await campaigns({ action: "save", subject: "Thanks", body: "Restock.", audience: { lists: ["physical"], buyersOnly: true } })).json();
    await campaigns({ action: "send", id: buyers.campaign.id });
    expect((sendBatch.mock.calls[1][0] as { to: string }[]).map((m) => m.to)).toEqual(["carol@example.com"]);
  });

  it("keeps each brand's people apart, and sends a one-brand campaign under that brand's name", async () => {
    const { shop } = workspace();
    const summary = await audienceSummary(STORE_ID);
    expect(summary.brands).toEqual([{ id: "standalone", name: "Standalone products" }, { id: shop.id, name: "Morrow" }]);
    expect(brandCount(summary, shop.id)).toBe(3); // bob signed up there, carol bought there, eve bagged there
    expect(brandCount(summary, "standalone")).toBe(2); // alice's free guide, carol's guide
    expect(listCount(summary, "digital", [shop.id])).toBe(1); // carol, through her guide; brands narrow lists
    expect(overlapCount(summary, ["standalone"])).toBe(1);

    const { campaign } = await (await campaigns({ action: "save", subject: "New totes", body: "In stock.", audience: { lists: ["digital", "physical", "other"], brands: [shop.id] } })).json();
    await campaigns({ action: "send", id: campaign.id });
    const batch = sendBatch.mock.calls[0][0] as { to: string; from: string; text: string }[];
    expect(batch.map((m) => m.to).sort()).toEqual(["bob@example.com", "carol@example.com", "eve@example.com"]);
    expect(batch[0].from).toMatch(/^Morrow </);
    expect(batch[0].text).toContain("hear from Morrow");
  });

  it("says so when nobody on the chosen lists can receive it", async () => {
    subscriber("dave@example.com");
    const { campaign } = await (await campaigns({ action: "save", subject: "Hi", body: "x", audience: { lists: ["physical"] } })).json();
    const response = await campaigns({ action: "send", id: campaign.id });
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/lists you chose/);
  });

  it("sends a campaign to everyone under the shop each person signed up on", async () => {
    const { shop } = workspace();
    const { campaign } = await (await campaigns({ action: "save", subject: "News", body: "Hello." })).json();
    await campaigns({ action: "send", id: campaign.id });
    const batch = sendBatch.mock.calls[0][0] as { to: string; from: string; html: string }[];
    const bob = batch.find((m) => m.to === "bob@example.com")!, dave = batch.find((m) => m.to === "dave@example.com")!;
    expect(bob.from).toMatch(/^Morrow </);
    expect(bob.html).toContain("asked to hear from Morrow about");
    expect(bob.html).toContain(`shop=${shop.id}`);
    expect(dave.from).not.toMatch(/^Morrow </);
  });

  it("reaches someone on two shops from either, under the shop the campaign is for", async () => {
    const { shop } = workspace();
    const second = seedStorefront(starterSite("Form Studio", "catalog"), STORE_ID, true);
    const bob = state.subscribers.find((s) => s.email === "bob@example.com")!;
    state.subscriber_storefronts.push({ subscriber_id: bob.id, storefront_id: second.id, store_id: STORE_ID, confirmed_at: new Date().toISOString() });
    const dave = state.subscribers.find((s) => s.email === "dave@example.com")!;
    state.subscriber_storefronts.push({ subscriber_id: dave.id, storefront_id: second.id, store_id: STORE_ID, confirmed_at: null });
    const lists = ["digital", "physical", "other"];
    const send = async (audience: unknown) => {
      nextDay();
      const { campaign } = await (await campaigns({ action: "save", subject: "News", body: "Hello.", audience })).json();
      await campaigns({ action: "send", id: campaign.id });
      return (sendBatch.mock.calls.at(-1)![0] as { to: string; from: string }[]).filter((m) => ["bob@example.com", "dave@example.com"].includes(m.to)).map((m) => [m.to, m.from.split(" <")[0]]);
    };
    // Dave hasn't confirmed the second shop, so he isn't on its list.
    expect(await send({ lists, brands: [second.id] })).toEqual([["bob@example.com", "Form Studio"]]);
    expect(await send({ lists, brands: [shop.id] })).toEqual([["bob@example.com", "Morrow"]]);
    expect(await send(null)).toContainEqual(["bob@example.com", "Morrow"]);
  });

  it("remembers which storefront a newsletter sign-up came from, only if it is the workspace's own", async () => {
    const { shop } = workspace();
    await subscribeNewsletter({ email: "new@example.com", storefrontId: shop.id }, STORE_ID);
    expect(state.subscribers.find((s) => s.email === "new@example.com")).toMatchObject({ storefront_id: shop.id, marketing_consent: false });
    await subscribeNewsletter({ email: "stray@example.com", storefrontId: randomUUID() }, STORE_ID);
    expect(state.subscribers.find((s) => s.email === "stray@example.com")?.storefront_id).toBeNull();
  });
});
