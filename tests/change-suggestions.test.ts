import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OWNER_ID, resetFakes, seedPhysicalStore, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import type { CjVariant } from "../lib/cj-options";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: vi.fn(), delete: vi.fn() }) }));
const cj = vi.hoisted(() => ({ variants: [] as unknown[] }));
vi.mock("../lib/cj", async (original) => ({
  ...(await original<typeof import("../lib/cj")>()), cjConfigured: () => true, cjProductImages: async () => [],
  cjProductDetails: async (pid: string) => ({ pid, name: "Dress", url: "", image: null, category: null, materials: [], packaging: [], hsCode: null, optionNames: ["Color", "Size"], variants: cj.variants }),
  cjShippingQuotes: async () => [{ name: "Post", cost: 700, minDays: 4, maxDays: 8 }],
}));
import { POST } from "../app/api/admin/suggestions/route";
import { createPersonalToken } from "../lib/mcp/oauth";
import { POST as mcpPost } from "../app/api/mcp/route";
import { listSuggestions, recentDecisions } from "../lib/change-suggestions";
import { editableStore, saveStoreDraft } from "../lib/mcp/stores";

const ORIGIN = "https://delivery.example.com", OTHER = "5e46ab45-1909-4087-81f2-1004d7c46689";
const decide = async (id: string, decision: string) => { const r = await POST(new Request(`${ORIGIN}/api/admin/suggestions`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN }, body: JSON.stringify({ id, decision }) })); return { status: r.status, body: await r.json() }; };
const option = (Color: string, Size: string, extra: Partial<CjVariant> = {}): CjVariant => ({ vid: `v-${Color}-${Size}`, sku: `CJ-${Color}-${Size}`, label: `${Color}-${Size}`, options: { Color, Size }, image: null, cost: 600, weight: 300, size: [1, 1, 1], stock: 9, usStock: 0, parcel: "a", ...extra });
let id = "";
const product = () => state.products.find((entry) => entry.id === id)!;
const edited = async (change: (document: Record<string, unknown>) => void) => { const { document } = await editableStore(id, OTHER); const copy = structuredClone(document) as Record<string, unknown>; change(copy); return copy; };
async function assistant(name: string, args: Record<string, unknown>, scopes: ("read" | "build" | "manage")[] = ["read", "build"], workspace = OTHER) {
  const { token } = await createPersonalToken("Claude", scopes, workspace);
  const response = await mcpPost(new Request(`${ORIGIN}/api/mcp`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }));
  return ((await response.json()) as { result: { isError?: boolean; structuredContent?: Record<string, unknown>; content: { text: string }[] } }).result;
}

/** A live product in a workspace that isn't PodStore's own. */
beforeEach(() => {
  resetFakes(); jar.clear(); jar.set("veilcode_owner", "owner-token"); vi.spyOn(console, "error").mockImplementation(() => {});
  state.stores.push({ ...state.stores[0], id: OTHER, name: "Another merchant" });
  state.stores[0].owner_user_id = null as never; state.stores[1].owner_user_id = OWNER_ID;
  id = seedPhysicalStore({ status: "published" }).product.id;
  // The fixtures use short ids; the editor's checks want real ones.
  const ids = new Map<string, string>(), real = (short: string) => { if (!ids.has(short)) ids.set(short, randomUUID()); return ids.get(short)!; };
  const move = (value: unknown) => JSON.parse(JSON.stringify(value).replaceAll(STORE_ID, OTHER).replace(/"((?:profile|rate|variant)-[a-z0-9-]+)"/g, (_, short) => `"${real(short)}"`));
  if (!state.shipping_profiles.some((profile) => profile.id === "profile-1")) state.shipping_profiles.push({ id: "profile-1", store_id: STORE_ID, name: "Standard" } as never);
  for (const table of ["products", "product_variants", "shipping_profiles", "shipping_rates"] as const) (state as Record<string, unknown>)[table] = move(state[table]);
  state.payment_connections.push({ ...(state.payment_connections[0] ?? {}), id: randomUUID(), store_id: OTHER, provider: "stripe", external_account_id: "acct_other", status: "connected", charges_enabled: true, payouts_enabled: true, requirements: [], livemode: false, is_current: true, integration: "controller", country: "US" } as never);
  cj.variants = [option("Black", "S"), option("Black", "M", { cost: 800 }), option("Khaki", "S"), option("Khaki", "M", { stock: 0 })];
});

describe("assistants and live products", () => {
  it("keeps a change as a suggestion and leaves the live product alone until it's approved", async () => {
    const before = structuredClone({ product: product(), variants: state.product_variants });
    const result = await saveStoreDraft(await edited((d) => { d.tagline = "Brighter"; }), OTHER, null, "Shorter tagline") as { waitingForApproval: boolean; suggestionId: string };
    expect(result.waitingForApproval).toBe(true);
    expect({ product: product(), variants: state.product_variants }).toEqual(before);
    const [review] = await listSuggestions(OTHER);
    expect(review).toMatchObject({ productName: "Glow Lamp", note: "Shorter tagline", other: ["Tagline"], removed: [], outOfDate: false });
    expect((await decide(result.suggestionId, "approve")).status).toBe(200);
    expect(product()).toMatchObject({ tagline: "Brighter", status: "published" });
    expect(await listSuggestions(OTHER)).toEqual([]);
    expect((await decide(result.suggestionId, "approve")).status).toBe(409);
  });
  it("offers CJ's in-stock options, with what each keeps, through the assistant tool", async () => {
    state.product_variants.splice(1); Object.assign(state.product_variants[0], { options: {}, supplier_url: `https://cjdropshipping.com/product/dress-p-${randomUUID()}.html`, supplier_sku: "confirm first" });
    const own = state.product_variants[0].id, price = state.product_variants[0].price_amount;
    const result = await assistant("suggest_cj_options", { product_id: id, note: "M costs more" });
    expect(result.isError, result.content[0].text).toBeFalsy();
    expect(state.product_variants).toHaveLength(1);
    const [review] = await listSuggestions(OTHER);
    expect(review.assistant).toBe("Claude");
    expect(review.lines.map((line) => [line.label, line.isNew, line.price, line.cost])).toEqual([["Black / S", false, price, 600], ["Black / M", true, price, 800], ["Khaki / S", true, price, 600]]);
    expect(review.lines[0].id).toBe(own);
    expect(review.lines[0].keep).toBeGreaterThan(review.lines[1].keep!);
    expect((await decide(review.id, "approve")).status).toBe(200);
    expect(state.product_variants.map((v) => v.supplier_sku)).toEqual(["CJ-Black-S", "CJ-Black-M", "CJ-Khaki-S"]);
    expect((await assistant("suggest_cj_options", { product_id: id, choices: { Color: ["Purple"] } })).isError).toBe(true);
  });
  it("won't approve over a newer save, and never writes back stock that has sold since", async () => {
    state.product_variants[0].stock = 5;
    const first = await saveStoreDraft(await edited((d) => { d.tagline = "One"; }), OTHER) as { suggestionId: string };
    const second = await saveStoreDraft(await edited((d) => { d.tagline = "Two"; for (const v of d.variants as Record<string, unknown>[]) { delete v.stock; delete v.stock_seen; } }), OTHER) as { suggestionId: string };
    expect((await listSuggestions(OTHER)).map((review) => review.id)).toEqual([second.suggestionId]);
    expect((await decide(first.suggestionId, "approve")).status).toBe(409);
    const kept = (state.product_change_suggestions.at(-1) as { document: { variants: { stock: number; stock_seen: number }[] } }).document.variants[0];
    expect(kept).toMatchObject({ stock: 5, stock_seen: 5 });
    product().revision += 1;
    expect((await listSuggestions(OTHER))[0].outOfDate).toBe(true);
    expect((await decide(second.suggestionId, "approve")).body.error).toMatch(/changed after/);
    expect(product().tagline).not.toBe("Two");
    expect((await decide(second.suggestionId, "decline")).status).toBe(200);
  });
  it("lets only an assistant with the manage permission approve, one named product at a time, and records it", async () => {
    const all = ["read", "build", "manage"] as ("read" | "build" | "manage")[];
    const { suggestionId } = await saveStoreDraft(await edited((d) => { d.tagline = "Brighter"; }), OTHER) as { suggestionId: string };
    const approve = { suggestion_id: suggestionId, confirm_name: "Glow Lamp", decision: "approve" };
    expect((await assistant("list_product_suggestions", {})).isError).toBe(true);
    expect((await assistant("decide_product_suggestion", approve)).isError).toBe(true);
    expect((await assistant("decide_product_suggestion", { ...approve, confirm_name: "Glow lamp" }, all)).content[0].text).toMatch(/exact product name/);
    expect((await assistant("decide_product_suggestion", { ...approve, decision: "used" }, all)).isError).toBe(true);
    expect(product().tagline).not.toBe("Brighter");
    const waiting = (await assistant("list_product_suggestions", {}, all)).structuredContent as { suggestions: Record<string, unknown>[] };
    expect(waiting.suggestions).toMatchObject([{ suggestion_id: suggestionId, product_name: "Glow Lamp", can_approve: true, also_changes: ["Tagline"], options_removed: [] }]);
    const done = await assistant("decide_product_suggestion", approve, all);
    expect(done.isError, done.content[0].text).toBeFalsy();
    expect(done.structuredContent).toMatchObject({ decision: "approved", live_product_changed: true, decided_by: "Claude" });
    expect(product()).toMatchObject({ tagline: "Brighter", status: "published" });
    expect((await assistant("decide_product_suggestion", approve, all)).isError).toBe(true);
    const mine = await saveStoreDraft(await edited((d) => { d.tagline = "Another"; }), OTHER) as { suggestionId: string };
    expect((await decide(mine.suggestionId, "decline")).status).toBe(200);
    expect((await recentDecisions(OTHER)).map(({ productName, approved, by }) => ({ productName, approved, by }))).toEqual(expect.arrayContaining([
      { productName: "Glow Lamp", approved: true, by: "Claude" }, { productName: "Glow Lamp", approved: false, by: null }]));
    expect(await recentDecisions(STORE_ID)).toEqual([]);
  });
  it("won't let an assistant approve an out-of-date change or another workspace's", async () => {
    const all = ["read", "build", "manage"] as ("read" | "build" | "manage")[];
    const { suggestionId } = await saveStoreDraft(await edited((d) => { d.tagline = "Late"; }), OTHER) as { suggestionId: string };
    const approve = { suggestion_id: suggestionId, confirm_name: "Glow Lamp", decision: "approve" };
    state.product_change_suggestions.forEach((row) => { row.store_id = STORE_ID; });
    expect((await assistant("decide_product_suggestion", approve, all)).isError).toBe(true);
    state.product_change_suggestions.forEach((row) => { row.store_id = OTHER; });
    product().revision += 1;
    expect((await assistant("list_product_suggestions", {}, all)).structuredContent).toMatchObject({ suggestions: [{ can_approve: false }] });
    expect((await assistant("decide_product_suggestion", approve, all)).content[0].text).toMatch(/changed after/);
    expect(product().tagline).not.toBe("Late");
  });
  it("refuses a broken change, signed-out visitors and other workspaces", async () => {
    await expect(saveStoreDraft(await edited((d) => { d.variants = []; }), OTHER)).rejects.toMatchObject({ status: 400 });
    await expect(saveStoreDraft(await edited(() => {}), STORE_ID)).rejects.toMatchObject({ status: 404 });
    const { suggestionId } = await saveStoreDraft(await edited((d) => { d.tagline = "Mine"; }), OTHER) as { suggestionId: string };
    state.product_change_suggestions.forEach((row) => { row.store_id = STORE_ID; });
    expect((await decide(suggestionId, "approve")).status).toBe(409);
    jar.clear();
    expect((await decide(suggestionId, "approve")).status).toBe(401);
    expect(product().tagline).not.toBe("Mine");
  });
});

describe("Google details from an assistant", () => {
  const google = () => (product().page as { google?: object }).google;
  it("wait for approval on a live product, say what Google is told, and change nothing else", async () => {
    const before = structuredClone(product());
    const sent = await assistant("suggest_google_details", { products: [{ product_id: id, category: 2169, gender: "unisex" }, { product_id: "not-yours", category: 2169 }], note: "From the name" });
    expect(sent.structuredContent).toMatchObject({ results: [{ product_id: id, done: "waiting_for_approval" }, { done: "failed" }] });
    expect(google()).toBeUndefined();
    const [review] = await listSuggestions(OTHER);
    expect(review).toMatchObject({ googleOnly: true, other: ["Google details"], google: ["Mugs", "Unisex"] });
    expect((await decide(review.id, "approve")).status).toBe(200);
    expect(google()).toEqual({ category: 2169, gender: "unisex" });
    expect((product().page as { sections: unknown[] }).sections).toHaveLength((before.page as { sections: unknown[] }).sections.length);
    // The short form, for assistants connected before the new tools existed, keeps what's already set.
    await assistant("save_store_draft", { document: { id, google: { ageGroup: "adult" } } });
    const [next] = await listSuggestions(OTHER);
    await decide(next.id, "approve");
    expect(google()).toEqual({ category: 2169, gender: "unisex", ageGroup: "adult" });
  });
  it("never push out another change that can still be approved", async () => {
    await saveStoreDraft(await edited((d) => { d.tagline = "Brighter"; }), OTHER);
    const refused = await assistant("save_store_draft", { document: { id, google: { category: 2169 } } });
    expect(refused).toMatchObject({ isError: true, content: [{ text: expect.stringContaining("Another change") }] });
    expect((await listSuggestions(OTHER))[0].other).toEqual(["Tagline"]);
  });
  it("save a draft straight away and refuse a wrong category or option", async () => {
    for (const bad of [{ category: 123456 }, { colorOption: "Finish" }, { gender: "women" }, {}]) expect((await assistant("save_store_draft", { document: { id, google: bad } })).isError).toBe(true);
    product().status = "draft";
    expect((await assistant("suggest_google_details", { products: [{ product_id: id, category: 2169 }] })).structuredContent).toMatchObject({ results: [{ done: "saved" }] });
    expect(google()).toEqual({ category: 2169 });
  });
});
