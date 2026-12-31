import "server-only";
import { HttpError } from "../http";
import { requireApp } from "../workspace-apps";
import { listPopups, savePopup, type PopupRow } from "../popups";
import { listStorefronts } from "../storefronts";
import { listDiscountCodes, describeDiscount } from "../discount-codes";
import { assistantReviewRef } from "./reviews";
import { campaignState, liveProblems, POPUP_TEMPLATES } from "../popups-shared";

// Pop-up campaigns for assistants (scope "build" to draft). Assistants write and revise drafts; going live
// stays with the owner in /admin/popups, where they see the preview first.

const EDITOR_URL = "/admin/popups";

function describe(p: PopupRow) {
  return {
    id: p.id, name: p.name, template: p.template, state: campaignState(p), status: p.status,
    storefrontIds: p.storefront_ids, startsAt: p.starts_at, endsAt: p.ends_at, priority: p.priority,
    discountCode: p.discount_code, content: p.content, rules: p.rules,
    results: { views: p.views, clicks: p.clicks, signups: p.signups, orders: p.stats.orders, revenueCents: p.stats.revenue, currency: p.stats.currency },
    createdBy: p.created_by,
  };
}

export async function assistantPopups(storeId: string) {
  await requireApp(storeId, "popups");
  const [popups, storefronts, codes] = await Promise.all([listPopups(storeId), listStorefronts(storeId).catch(() => []), listDiscountCodes(storeId).catch(() => [])]);
  return {
    popups: popups.map(describe),
    templates: POPUP_TEMPLATES.map((t) => ({ key: t.key, name: t.name, description: t.description, layout: t.content.layout, offer: t.content.offer })),
    storefronts: storefronts.flatMap((s) => { const site = s.site_published ?? s.site_draft; return site ? [{ id: s.id, name: site.name }] : []; }),
    discountCodes: codes.filter((c) => !c.sale_id).map((c) => ({ code: c.code, offer: describeDiscount(c), usable: c.usable, expiresAt: c.expires_at })),
    editorUrl: EDITOR_URL,
  };
}

export async function assistantSavePopup(input: Record<string, unknown>, storeId: string) {
  await requireApp(storeId, "popups");
  if (input.popup_id) {
    const current = (await listPopups(storeId)).find((p) => p.id === input.popup_id);
    if (!current) throw new HttpError(404, "That pop-up no longer exists.");
    if (current.status === "live") throw new HttpError(409, "This pop-up is live. Ask the owner to pause it in the admin before changing it, or make a new draft.");
  }
  const given = input.content as Record<string, unknown> | undefined;
  const content = given && given.review !== undefined ? { ...given, review: await assistantReviewRef(given.review, storeId) } : given;
  const { popup } = await savePopup({
    id: input.popup_id, template: input.template, name: input.name, content, rules: input.rules,
    startsAt: input.starts_at, endsAt: input.ends_at, storefrontIds: input.storefront_ids, discountCode: input.discount_code, priority: input.priority,
  }, storeId, "assistant");
  const problems = liveProblems(popup);
  return {
    popup: describe({ ...popup, stats: { orders: 0, revenue: 0, currency: null } }),
    readyToGoLive: problems.length === 0,
    ...(problems.length ? { toFixBeforeLive: problems } : {}),
    editorUrl: EDITOR_URL,
    next: "Saved as a draft; it isn't showing to anyone. The owner previews it and presses Go live in the admin.",
  };
}
