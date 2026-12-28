import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { billingSessionsExpire, couponsCreate, resetFakes, seedPhysicalStore, seedProduct, seedStorefront, sessionsCreate, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { starterSite } from "../lib/store-site";
import { startCartCheckout } from "../lib/cart-checkout";
import { quoteBagCode } from "../lib/bag-codes";
import { createDiscountCode, setDiscountCodeActive } from "../lib/discount-codes";
import { deleteSale, getSale, listSales, runningSale, saleProfit, saveSale, startSale, stopSale } from "../lib/sales";
import { campaignSaleBlock } from "../lib/campaigns";
import { landingUrl, linkChoices } from "../lib/link-destinations";
import { livePopupsFor, savePopup, setPopupStatus } from "../lib/popups";
import { draftTexts, followTexts, type SaleFacts } from "../lib/sales-shared";
import { freeShippingWords } from "../lib/free-shipping";

const DAY = 86_400_000, soon = (days: number) => new Date(Date.now() + days * DAY).toISOString();
let shop: string, other: string, tray: string, bowl: string, elsewhere: string;
beforeEach(() => {
  resetFakes();
  vi.spyOn(console, "error").mockImplementation(() => {});
  const a = seedProduct({ name: "Tray", price_amount: 4000 }), b = seedProduct({ name: "Bowl", price_amount: 2000 }), c = seedProduct({ name: "Lamp", price_amount: 3000 });
  tray = a.id; bowl = b.id; elsewhere = c.id;
  const kitchen = { id: "kitchen", slug: "kitchen", name: "Kitchen", description: "", productIds: [tray] };
  shop = seedStorefront({ ...starterSite("Willow", "catalog"), productIds: [tray, bowl], collections: [kitchen] }, STORE_ID).id;
  other = seedStorefront({ ...starterSite("Fern", "catalog"), productIds: [elsewhere] }, STORE_ID).id;
  for (const product of state.products) product.storefront_id = product.id === elsewhere ? other : shop;
  state.workspace_apps = [{ store_id: STORE_ID, app_key: "popups" }, { store_id: STORE_ID, app_key: "countdown" }] as never;
  let made = 0;
  couponsCreate.mockImplementation(async () => ({ id: `coupon_${++made}` }));
});
const item = (productId: string) => ({ productId, variantId: null, quantity: 1 });
const sale = (over: Record<string, unknown> = {}) => ({ storefrontId: shop, scope: "storefront", kind: "percent", value: 20, code: "WILLOW20", startsAt: new Date().toISOString(), endsAt: soon(3), parts: ["popup", "countdown", "announcement", "email", "link"], ...over });
const started = async (over: Record<string, unknown> = {}) => startSale({ id: (await saveSale(sale(over), STORE_ID)).id, acknowledged: true }, STORE_ID);
const pay = (storefront: string, items: unknown[], code?: string) => startCartCheckout(STORE_ID, randomUUID(), items, storefront, undefined, undefined, code);

it("keeps a draft's code, pop-up and link out of shoppers' reach until the sale starts", async () => {
  const draft = await saveSale(sale(), STORE_ID);
  expect(draft.state).toBe("Draft");
  expect(state.discount_codes[0]).toMatchObject({ code: "WILLOW20", active: false, sale_id: draft.id });
  expect(state.short_links[0]).toMatchObject({ slug: "willow20", active: false });
  expect(state.email_campaigns[0]).toMatchObject({ status: "draft", sale_id: draft.id });
  await expect(quoteBagCode(STORE_ID, shop, "WILLOW20", [item(tray)])).rejects.toMatchObject({ status: 409 });
  expect(await runningSale(STORE_ID, shop)).toBeNull();
});

it("takes the amount off at checkout, worked out by the server, and not through Stripe's own code box", async () => {
  await started();
  await pay(shop, [item(tray), item(bowl)], "willow20");
  expect(couponsCreate).toHaveBeenCalledWith(expect.objectContaining({ amount_off: 1200, currency: "usd" }), expect.anything());
  const session = sessionsCreate.mock.calls[0][0];
  expect(session.discounts).toEqual([{ coupon: "coupon_1" }]);
  expect(session.allow_promotion_codes).toBeUndefined();
  expect(session.metadata.discount_code).toBe("WILLOW20");
});

it("refuses a storefront's code at another storefront's checkout", async () => {
  await started();
  await expect(pay(other, [item(elsewhere)], "WILLOW20")).rejects.toMatchObject({ status: 409, message: expect.stringContaining("doesn't work in this store") });
  expect(sessionsCreate).not.toHaveBeenCalled();
});

it("only discounts what the code covers, and refuses a bag without it", async () => {
  await createDiscountCode({ code: "KITCHEN10", kind: "percent", value: 10, scope: "collection", storefrontId: shop, collectionId: "kitchen" }, STORE_ID);
  expect(await quoteBagCode(STORE_ID, shop, "KITCHEN10", [item(tray), item(bowl)])).toMatchObject({ amount: 400 });
  await expect(quoteBagCode(STORE_ID, shop, "KITCHEN10", [item(bowl)])).rejects.toMatchObject({ status: 409 });
  await setDiscountCodeActive({ id: state.discount_codes[0].id, active: false }, STORE_ID);
  await expect(pay(shop, [item(tray)], "KITCHEN10")).rejects.toMatchObject({ status: 409 });
});

it("never lets a code reach another merchant's storefront or products", async () => {
  await expect(saveSale(sale(), randomUUID())).rejects.toMatchObject({ status: 400 });
  await expect(saveSale(sale({ scope: "products", productIds: [elsewhere] }), STORE_ID)).rejects.toMatchObject({ status: 400 });
  const mine = await saveSale(sale(), STORE_ID);
  const stranger = randomUUID();
  for (const act of [getSale(mine.id, stranger), startSale({ id: mine.id }, stranger), stopSale(mine.id, stranger), deleteSale(mine.id, stranger)]) await expect(act).rejects.toMatchObject({ status: 404 });
});

it("names a sale after its offer until the owner names it, and never shows that name to shoppers", async () => {
  const made = await saveSale(sale(), STORE_ID);
  expect(made.name).toBe("20% off at Willow");
  expect((await saveSale({ id: made.id, name: made.name, kind: "percent", value: 25 }, STORE_ID)).name).toBe("25% off at Willow");
  expect((await saveSale({ id: made.id, name: "Clear old stock", kind: "percent", value: 30 }, STORE_ID)).name).toBe("Clear old stock");
  await startSale({ id: made.id, acknowledged: true }, STORE_ID);
  expect(JSON.stringify(await livePopupsFor(STORE_ID, { ...starterSite("Willow", "catalog"), id: shop }, "/shops/x", []))).not.toMatch(/clear old stock|20% off/i);
});

it("changes every part at once, and stops them all together", async () => {
  const live = await started();
  const site = { ...starterSite("Willow", "catalog"), id: shop };
  expect(await livePopupsFor(STORE_ID, site, "/shops/x", [])).toMatchObject([{ code: "WILLOW20", endsAt: live.ends_at, bagCode: true }]);
  const changed = await saveSale({ id: live.id, kind: "percent", value: 30, endsAt: soon(5) }, STORE_ID);
  expect(changed.texts.announcement).toContain("30% off");
  expect(changed.texts.popupHeading).toContain("30% off");
  expect(changed.texts.emailBody).toContain("30% off");
  expect(await quoteBagCode(STORE_ID, shop, "WILLOW20", [item(tray)])).toMatchObject({ amount: 1200 });
  await pay(shop, [item(tray)], "WILLOW20");
  await stopSale(live.id, STORE_ID);
  expect(billingSessionsExpire).toHaveBeenCalled();
  expect(await runningSale(STORE_ID, shop)).toBeNull();
  expect(await livePopupsFor(STORE_ID, site, "/shops/x", [])).toEqual([]);
  await expect(quoteBagCode(STORE_ID, shop, "WILLOW20", [item(tray)])).rejects.toMatchObject({ message: "WILLOW20 has ended." });
  await expect(saveSale({ id: live.id, value: 50, kind: "percent" }, STORE_ID)).rejects.toMatchObject({ status: 409 });
});

it("ends everywhere by itself, with only the clock moving", async () => {
  const live = await started(), site = { ...starterSite("Willow", "catalog"), id: shop }, target = { product_id: null, storefront_id: shop, sale_id: live.id };
  const seen = async () => ({
    running: !!(await runningSale(STORE_ID, shop)), popups: (await livePopupsFor(STORE_ID, site, "/shops/x", [])).length,
    link: (await landingUrl(STORE_ID, target)).includes("code="), email: await campaignSaleBlock(STORE_ID, live.id),
    code: await quoteBagCode(STORE_ID, shop, "WILLOW20", [item(tray)]).then(() => "works", (error: Error) => error.message),
    state: (await listSales(STORE_ID))[0].state, choice: (await linkChoices(STORE_ID, "https://x.test")).find((entry) => entry.value === `sale:${live.id}`)?.hidden ?? false,
  });
  const end = Date.parse(live.ends_at), rows = JSON.stringify([state.sales, state.popup_campaigns, state.discount_codes, state.short_links]);
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(end - 1000);
    expect(await seen()).toEqual({ running: true, popups: 1, link: true, email: null, code: "works", state: "Running", choice: false });
    vi.setSystemTime(end + 1000);
    expect(await seen()).toEqual({ running: false, popups: 0, link: false, email: expect.stringContaining("is over"), code: "WILLOW20 has ended.", state: "Ended", choice: true });
    // Nothing had to run or be written for it to end.
    expect(JSON.stringify([state.sales, state.popup_campaigns, state.discount_codes, state.short_links])).toBe(rows);
  } finally { vi.useRealTimers(); }
});

it("ends by itself at its end time", async () => {
  await started();
  expect(await runningSale(STORE_ID, shop, Date.now() + 4 * DAY)).toBeNull();
  state.sales[0].ends_at = new Date(Date.now() - 1000).toISOString();
  await expect(pay(shop, [item(tray)], "WILLOW20")).rejects.toMatchObject({ message: "WILLOW20 has ended." });
});

it("asks before starting a sale that loses money or has an unknown cost", async () => {
  const { product, variants } = seedPhysicalStore();
  state.storefronts[0].site_published!.productIds.push(product.id);
  state.products.find((row) => row.id === product.id)!.storefront_id = shop;
  for (const variant of state.product_variants.filter((row) => row.product_id === product.id)) { variant.unit_cost = null as never; }
  const draft = await saveSale(sale(), STORE_ID);
  expect((await saleProfit(draft, STORE_ID)).unknown).toBe(1);
  await expect(startSale({ id: draft.id }, STORE_ID)).rejects.toMatchObject({ status: 409 });
  for (const variant of state.product_variants.filter((row) => row.product_id === product.id)) variant.unit_cost = variants[0].price_amount;
  expect((await saleProfit(draft, STORE_ID)).losses).toBe(1);
  expect((await startSale({ id: draft.id, acknowledged: true }, STORE_ID)).state).toBe("Running");
});

it("counts an order that used the code and came by the link once", async () => {
  const live = await started();
  const at = new Date(Date.now() + 1000).toISOString();
  const order = (over: object) => ({ id: randomUUID(), store_id: STORE_ID, currency: "usd", refunded_amount: 0, discount_amount: 0, amount_total: 1000, discount_code: null, created_at: at, ...over });
  state.orders.push(order({ stripe_session_id: "both", discount_code: "WILLOW20" }) as never, order({ stripe_session_id: "link" }) as never, order({ stripe_session_id: "neither" }) as never);
  state.checkouts.push({ id: randomUUID(), store_id: STORE_ID, link_slug: "willow20", stripe_session_id: "both" } as never, { id: randomUUID(), store_id: STORE_ID, link_slug: "willow20", stripe_session_id: "link" } as never);
  const [row] = await listSales(STORE_ID);
  expect(row.id).toBe(live.id);
  expect(row.results).toMatchObject({ orders: 2, revenue: 2000 });
});

it("sends a sale's email only while the sale runs", async () => {
  const draft = await saveSale(sale(), STORE_ID);
  expect(await campaignSaleBlock(STORE_ID, draft.id)).toContain("Start the sale");
  await startSale({ id: draft.id, acknowledged: true }, STORE_ID);
  expect(await campaignSaleBlock(STORE_ID, draft.id)).toBeNull();
  await stopSale(draft.id, STORE_ID);
  expect(await campaignSaleBlock(STORE_ID, draft.id)).toContain("is over");
});

it("opens the sale with its code from the short link, and the storefront once it's over", async () => {
  const live = await started({ scope: "collection", collectionId: "kitchen" });
  const target = { product_id: null, storefront_id: shop, sale_id: live.id };
  expect(await landingUrl(STORE_ID, target)).toMatch(/\/collections\/kitchen\?code=WILLOW20$/);
  await stopSale(live.id, STORE_ID);
  expect(await landingUrl(STORE_ID, target)).not.toContain("code=");
});

it("won't put a pop-up live with a countdown its code doesn't back, or free shipping the store doesn't offer", async () => {
  await createDiscountCode({ code: "FOREVER", kind: "percent", value: 10, scope: "storefront", storefrontId: shop }, STORE_ID);
  const { popup } = await savePopup({ template: "flash_sale", name: "Flash", storefrontIds: [shop], discountCode: "FOREVER", endsAt: soon(1), content: { offer: "code", countdown: true, heading: "Flash" } }, STORE_ID);
  await expect(setPopupStatus(popup.id, "live", STORE_ID)).rejects.toMatchObject({ message: expect.stringContaining("no end date") });
  const free = await savePopup({ template: "free_shipping", name: "Free" }, STORE_ID);
  await expect(setPopupStatus(free.popup.id, "live", STORE_ID)).rejects.toMatchObject({ message: expect.stringContaining("no free-shipping amount") });
});

it("names the store's real free-shipping amount", () => {
  expect(freeShippingWords({ threshold: 5000 } as never, false, false)).toBe("orders of $50 or more");
  expect(freeShippingWords({ threshold: 7550 } as never, false, true)).toBe("US orders of $75.50 or more");
  expect(freeShippingWords(null, true, true)).toBe("every US order");
  expect(freeShippingWords(null, false, false)).toBeNull();
});

it("keeps the owner's own words and swaps only the offer, code and dates", () => {
  const before: SaleFacts = { offer: "10% off", what: "everything", code: "SAVE10", endsAt: "2027-01-04T23:59:00Z", timeZone: "UTC", storeName: "Willow", emailFirst: false };
  const after = { ...before, offer: "20% off", code: "SAVE20" };
  const words = { ...draftTexts(before), announcement: "Psst: 10% off with SAVE10, not 110% off." };
  const next = followTexts(before, after, words);
  expect(next.announcement).toBe("Psst: 20% off with SAVE20, not 110% off.");
  expect(next.popupHeading).toBe("20% off everything");
});
