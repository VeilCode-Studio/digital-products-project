import "server-only";
import { HttpError } from "../http";
import { getSale, listSales, saleProfit, saveSale, type SaleDetail, type SaleRow } from "../sales";
import { saleShops } from "../sale-shops";
import { installedApps } from "../workspace-apps";

// Sales for assistants: read them with their results, and draft one. Starting, changing a started one and
// stopping stay with the owner in /admin/discounts, who sees the profit check first.

const EDITOR_URL = "/admin/discounts";

const describe = (sale: SaleRow) => ({
  id: sale.id, name: sale.name, state: sale.state, storefrontId: sale.storefront_id, storefront: sale.storefront, offer: sale.offer, worksOn: sale.what,
  scope: sale.scope, collectionId: sale.collection_id, productIds: sale.product_ids, code: sale.code, startsAt: sale.starts_at, endsAt: sale.ends_at, timeZone: sale.time_zone,
  appearsIn: sale.parts, link: sale.linkUrl, email: sale.emailStatus,
  results: { views: sale.results.views, signups: sale.results.signups, orders: sale.results.orders, revenueCents: sale.results.revenue, currency: sale.results.currency },
  createdBy: sale.created_by, editorUrl: `${EDITOR_URL}/sale/${sale.id}`,
});

export async function assistantSales(storeId: string) {
  const [sales, shops, apps] = await Promise.all([listSales(storeId), saleShops(storeId), installedApps(storeId)]);
  return {
    // The newest are plenty for an assistant to read.
    sales: sales.slice(0, 100).map(describe),
    storefronts: shops.map((shop) => ({ id: shop.id, name: shop.name, published: shop.published, collections: shop.collections, products: shop.products.map(({ id, name, price, currency }) => ({ id, name, priceCents: price, currency })) })),
    availableParts: { popup: apps.includes("popups"), countdown: apps.includes("countdown"), announcement: true, email: true, link: true },
    editorUrl: EDITOR_URL,
  };
}

export async function assistantSaveSale(input: Record<string, unknown>, storeId: string) {
  const existing = input.sale_id ? await getSale(input.sale_id, storeId) : null;
  if (existing && existing.status !== "draft") throw new HttpError(409, "This sale has been started. Only the owner can change it, in the dashboard.");
  const offer = input.percent_off !== undefined ? { kind: "percent", value: input.percent_off } : input.amount_off !== undefined ? { kind: "amount", value: input.amount_off, currency: "usd" } : null;
  if (!existing && !offer) throw new HttpError(400, "Give percent_off or amount_off.");
  const texts = (input.texts && typeof input.texts === "object" ? input.texts : {}) as Record<string, unknown>;
  const sale: SaleDetail = await saveSale({
    id: input.sale_id, name: input.name, ...(offer ?? {}), storefrontId: input.storefront_id, scope: input.scope, collectionId: input.collection_id, productIds: input.product_ids,
    code: input.code, startsAt: input.starts_at ?? existing?.starts_at ?? new Date().toISOString(), endsAt: input.ends_at, timeZone: input.time_zone,
    parts: input.appears_in ?? existing?.parts ?? ["announcement", "email", "link"], emailFirst: input.ask_for_email,
    texts: { announcement: texts.announcement, countdownLabel: texts.countdown_label, popupHeading: texts.popup_heading, popupBody: texts.popup_body, emailSubject: texts.email_subject, emailBody: texts.email_body },
  }, storeId, "assistant");
  const profit = await saleProfit(sale, storeId);
  return {
    sale: describe(sale), texts: sale.texts,
    profitPerSale: profit.rows.map((row) => ({ product: row.name, option: row.option, priceCents: row.price, salePriceCents: row.salePrice, profitNowCents: row.before, profitInSaleCents: row.after, problem: row.problem })),
    ...(profit.losses || profit.unknown ? { warning: `${profit.losses} products lose money at this price and ${profit.unknown} have a cost PodStore doesn't know. Tell the merchant.` } : {}),
    next: "Saved as a draft; nothing shows to shoppers and its code doesn't work yet. The merchant checks it and presses Start sale in the dashboard, and sends the email themselves.",
  };
}
