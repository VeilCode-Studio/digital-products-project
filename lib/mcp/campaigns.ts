import "server-only";
import { audienceSummary, listCampaigns, saveCampaign, showcaseProducts, SHOWCASE_MAX } from "../campaigns";
import { AUDIENCE_LISTS, audienceCount, brandCount, describeAudience, listCount, overlapCount, type AudienceList, type AudienceSummary } from "../audience-lists";
import type { EmailCampaign } from "../database.types";
import { campaignReview } from "../campaigns";
import { HttpError } from "../http";
import { assistantReviewRef } from "./reviews";

// Email campaigns for assistants. An assistant can write and revise drafts (scope "build"); sending
// stays with the owner in /admin/campaigns, where they can email themselves a test first.

const EDITOR_URL = "/admin/campaigns";

function describe(campaign: EmailCampaign, summary?: AudienceSummary) {
  return {
    id: campaign.id,
    status: campaign.status,
    subject: campaign.subject,
    body: campaign.body,
    buttonLabel: campaign.button_label,
    buttonUrl: campaign.button_url,
    productIds: campaign.product_ids ?? [],
    review: campaign.review ?? null,
    audience: campaign.audience ?? null,
    to: describeAudience(campaign.audience ?? null, summary?.brands),
    updatedAt: campaign.updated_at,
  };
}

function lists(summary: AudienceSummary) {
  return {
    subscribers: summary.total,
    lists: Object.fromEntries(AUDIENCE_LISTS.map((list) => [list, listCount(summary, list)])),
    onBothProductLists: overlapCount(summary),
    buyers: audienceCount(summary, { lists: [...AUDIENCE_LISTS], buyersOnly: true }),
    brands: summary.brands.map((brand) => ({ id: brand.id, name: brand.name, people: brandCount(summary, brand.id) })),
  };
}

export async function assistantCampaigns(storeId: string) {
  const [campaigns, summary] = await Promise.all([listCampaigns(storeId), audienceSummary(storeId)]);
  return { audience: lists(summary), campaigns: campaigns.slice(0, 20).map((c) => describe(c, summary)), editorUrl: EDITOR_URL };
}

/** Saves a draft (new, or an existing draft by id) and says which picked products the email will show. */
export async function assistantSaveCampaign(
  input: { campaign_id?: string; subject: string; body: string; button_label?: string; button_url?: string; product_ids?: string[]; lists?: AudienceList[]; buyers_only?: boolean; brands?: string[]; review?: unknown },
  storeId: string,
) {
  const productIds = input.product_ids ?? [];
  const campaign = await saveCampaign({
    ...(input.campaign_id ? { id: input.campaign_id } : {}),
    subject: input.subject,
    body: input.body,
    buttonLabel: input.button_label ?? "",
    buttonUrl: input.button_url ?? "",
    productIds,
    ...(input.review === undefined ? {} : { review: await assistantReviewRef(input.review, storeId) }),
    audience: input.lists || input.buyers_only || input.brands?.length
      ? { lists: input.lists ?? [...AUDIENCE_LISTS], buyersOnly: !!input.buyers_only, brands: input.brands ?? [] } : null,
  }, storeId);
  const [shown, summary] = await Promise.all([showcaseProducts(campaign.product_ids ?? [], storeId), audienceSummary(storeId)]);
  // Said now rather than when the owner presses Send.
  const reviewProblem = await campaignReview(campaign, storeId).then(() => null, (error) => { if (error instanceof HttpError) return error.message; throw error; });
  const hidden = productIds.filter((id) => !shown.some((product) => product.id === id));
  return {
    campaign: describe(campaign, summary),
    showcased: shown.map((product) => ({ id: product.id, name: product.name, url: product.url })),
    ...(hidden.length ? { notShown: hidden, notShownReason: "Only published products appear in an email. Publish these before sending, or the email goes out without them." } : {}),
    ...(reviewProblem ? { toFixBeforeSending: reviewProblem } : {}),
    reaches: audienceCount(summary, campaign.audience ?? null),
    audience: lists(summary),
    editorUrl: EDITOR_URL,
    next: `Saved as a draft; nothing was sent. The owner reviews it, emails a test, and sends it in the admin. Up to ${SHOWCASE_MAX} products per email.`,
  };
}
