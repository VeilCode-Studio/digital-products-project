import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { OWNER_ID, resetFakes, seedOrder, seedProduct, seedStorefront, state, supabase } from "./fakes";
import { hashToken } from "../lib/tokens";
import { answerMarketing, approvedReviews, reviewContext, setReviewStatus, submitReview, withdrawReview, type Review } from "../lib/reviews";
import { emailReviews, siteReviews, usableReviews } from "../lib/review-marketing";
import { cutTo, parseReviewRef, placeReview, refKey, reviewText, splitSentences, textMark, type UsableReview } from "../lib/review-refs";
import { buildCampaignEmail, campaignReview, parseCampaign, saveCampaign } from "../lib/campaigns";
import { buildAutomationEmail, ingredients, parseStep } from "../lib/email-automations";
import { livePopupsFor, savePopup, setPopupStatus } from "../lib/popups";
import { assistantReviewRef, assistantReviews, assistantSiteReviews } from "../lib/mcp/reviews";
import { parseSavedSection, parseStoreSite, starterSite, type SiteProduct, type SiteSection } from "../lib/store-site";
import { SITE_TEMPLATES } from "../lib/site-templates";
import { SiteHome } from "../components/catalog/site-view";
import { STORE_ID } from "../lib/store-config";

const WORDS = "I was unsure at first. Dr. Lee told me to try it — and wow!\nIt lasted all winter, 3 p.m. to dusk. Would buy again & again <3";
const PRODUCT = "8d5a7c1e-1111-4222-8333-444455556666";
const other = "11111111-2222-4333-8444-555555555555";
beforeEach(() => { resetFakes(); vi.spyOn(console, "error").mockImplementation(() => {}); });

/** A storefront with one product, a paid order and its published review that may be used. */
function published(overrides: Partial<Review> = {}, order: Parameters<typeof seedOrder>[0] = {}, storeId = STORE_ID, productId = PRODUCT) {
  const product = seedProduct({ id: productId, store_id: storeId, slug: `lamp-${productId.slice(0, 4)}`, name: "Lamp" });
  const front = seedStorefront({ ...starterSite("Morrow", "catalog"), productIds: [product.id] }, storeId);
  const bought = seedOrder({ product_id: product.id, store_id: storeId, stripe_session_id: `cs_live_${randomUUID()}`, download_token_hash: randomUUID(), ...order });
  const review = {
    id: randomUUID(), store_id: storeId, order_id: bought.id, product_id: product.id, rating: 4, title: "Warm light", body: WORDS, display_name: "Sam K.", status: "approved",
    marketing_ok: true, marketing_answered_at: null, verified: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), approved_at: null, ...overrides,
  } as Review;
  state.reviews.push(review as never);
  return { product, front, review, order: bought };
}
const usable = async (storeId = STORE_ID) => (await usableReviews(storeId)).map((review) => review.id);
const item = (id: string): SiteProduct => ({ id, slug: "lamp", href: "/s/lamp", name: "Lamp", tagline: "", kind: "physical", image: null, price: 100, currency: "usd", draft: false, variants: [] });
const quote = (change: Partial<SiteSection>): SiteSection => ({ id: "quote-1", type: "quote", enabled: true, title: "", text: "", ...change });

describe("shortening", () => {
  const review = { id: other, productId: PRODUCT, productName: "Lamp", storefrontId: null, rating: 4, title: null, body: WORDS, name: "Sam K.", createdAt: "" } satisfies UsableReview;
  it("splits into whole sentences that are exact pieces of the review", () => {
    expect(splitSentences(WORDS).map((s) => s.text)).toEqual([
      "I was unsure at first.", "Dr. Lee told me to try it — and wow!", "It lasted all winter, 3 p.m. to dusk.", "Would buy again & again <3",
    ]);
    for (const s of splitSentences(WORDS)) expect(WORDS.slice(s.start, s.end)).toBe(s.text);
    expect(splitSentences("とても良い。また買います。").map((s) => s.text)).toEqual(["とても良い。", "また買います。"]);
    expect(splitSentences("")).toEqual([]);
  });
  it("keeps neighbouring sentences word for word and marks the cut", () => {
    const placed = placeReview(cutTo(review, 1, 2), review)!;
    expect(placed.text).toBe("Dr. Lee told me to try it — and wow!\nIt lasted all winter, 3 p.m. to dusk.");
    expect(WORDS).toContain(placed.text);
    expect(reviewText(placed)).toBe(`[…] ${placed.text} […]`);
    expect(placed.rating).toBe(4);
    expect(cutTo(review, 0, 3)).toEqual({ id: other });
  });
  it("shows nothing for a cut inside a sentence, a crafted reference or changed words", () => {
    expect(placeReview({ id: other, start: 2, end: 22, mark: textMark(WORDS) }, review)).toBeNull();
    expect(placeReview(cutTo(review, 1, 1), { ...review, body: `${WORDS}!` })).toBeNull();
    expect(placeReview({ id: randomUUID() }, review)).toBeNull();
    expect(parseReviewRef({ id: other, text: "Better words", rating: 5 })).toEqual({ id: other });
    expect(parseReviewRef({ id: "x" })).toBeNull();
    expect(parseReviewRef({ id: other, start: 4, end: 2, mark: "a" })).toBeNull();
  });
});

describe("which reviews may be used", () => {
  it("needs a published review, a yes, a verified purchase, words, a kept order and a live product", async () => {
    const { review, order, product } = published();
    expect(await usable()).toEqual([review.id]);
    const without = async (row: object, change: object) => { const before = { ...row }; Object.assign(row, change); const ids = await usable(); for (const key of Object.keys(change)) delete (row as Record<string, unknown>)[key]; Object.assign(row, before); return ids; };
    for (const change of [{ status: "hidden" }, { status: "pending" }, { status: "withdrawn" }, { marketing_ok: false }, { marketing_ok: null }, { verified: false }, { title: null, body: null }])
      expect(await without(review, change)).toEqual([]);
    expect(await without(order, { refunded_amount: order.amount_total })).toEqual([]);
    expect(await without(order, { cancelled_at: new Date().toISOString() })).toEqual([]);
    expect(await without(order, { refunded_amount: 100 })).toEqual([review.id]);
    expect(await without(product, { status: "draft" })).toEqual([]);
    expect(await without(product, { deleted_at: new Date().toISOString() })).toEqual([]);
  });
  it("never crosses workspaces, or storefronts of one workspace", async () => {
    const mine = published(), theirs = published({}, {}, other, randomUUID());
    expect(await usable()).toEqual([mine.review.id]);
    expect(await usableReviews(STORE_ID, [theirs.review.id])).toEqual([]);
    const site = { ...starterSite("Second", "catalog"), productIds: [randomUUID()] };
    expect(await siteReviews(STORE_ID, site, [quote({ review: { id: mine.review.id } })])).toEqual({});
    expect(await emailReviews(STORE_ID, [{ id: theirs.review.id }])).toEqual([null]);
    await expect(assistantReviewRef({ id: theirs.review.id }, STORE_ID)).rejects.toMatchObject({ status: 409 });
  });
  it("reads nothing when no block uses a review, and leaves the page up when reading fails", async () => {
    const { front, review } = published();
    supabase.from.mockClear();
    expect(await siteReviews(STORE_ID, front.site_draft!, [quote({ title: "Typed" }), quote({ enabled: false, review: { id: review.id } })])).toEqual({});
    expect(supabase.from).not.toHaveBeenCalled();
    state.dbError = true;
    expect(await siteReviews(STORE_ID, front.site_draft!, [quote({ review: { id: review.id } })])).toEqual({});
  });
});

describe("the buyer's say", () => {
  const token = "t".repeat(43);
  const linked = (change = {}) => seedOrder({ product_id: seedProduct({ id: PRODUCT }).id, stripe_session_id: "cs_live_1", review_token_hash: hashToken(token), ...change });
  const send = (change = {}) => submitReview({ token, rating: 5, name: "Sam K.", body: "Lovely.", marketing: true, ...change });
  it("must be asked, and can be changed at any time", async () => {
    linked();
    await expect(send({ marketing: undefined })).rejects.toMatchObject({ status: 400 });
    await expect(send({ marketing: "yes" })).rejects.toMatchObject({ status: 400 });
    await send();
    const row = state.reviews[0];
    expect(row).toMatchObject({ marketing_ok: true, verified: true, status: "pending" });
    await setReviewStatus({ id: row.id, status: "approved", updatedAt: row.updated_at });
    expect(await usable()).toEqual([row.id]);
    await answerMarketing({ token, marketing: false });
    expect(await usable()).toEqual([]);
    expect((await approvedReviews(PRODUCT)).count).toBe(1);
    await expect(answerMarketing({ token, marketing: true, name: "Samantha" })).rejects.toMatchObject({ status: 409 });
    await answerMarketing({ token, marketing: true, name: "Sam K." });
    expect(await usable()).toEqual([row.id]);
  });
  it("lets them withdraw: gone everywhere, words erased, and the owner can't bring it back", async () => {
    linked(); await send();
    const row = state.reviews[0];
    await setReviewStatus({ id: row.id, status: "approved", updatedAt: row.updated_at });
    await withdrawReview({ token });
    expect(row).toMatchObject({ status: "withdrawn", title: null, body: null, display_name: "Withdrawn", marketing_ok: false });
    expect((await approvedReviews(PRODUCT)).count).toBe(0);
    for (const status of ["approved", "hidden", "pending"]) await expect(setReviewStatus({ id: row.id, status, updatedAt: row.updated_at })).rejects.toMatchObject({ status: 409 });
    await expect(answerMarketing({ token, marketing: true, name: "Withdrawn" })).rejects.toMatchObject({ status: 409 });
    await send({ body: "Second thoughts." });
    expect(row).toMatchObject({ status: "pending", body: "Second thoughts." });
  });
  it("marks only real purchases: not free orders, given-away gift cards, or the owner's own", async () => {
    const order = linked({ amount_total: 0 });
    await send(); expect(state.reviews[0].verified).toBe(false);
    const card = { id: randomUUID(), store_id: STORE_ID, source: "owner" };
    state.gift_cards.push(card); state.gift_card_redemptions.push({ gift_card_id: card.id, stripe_session_id: order.stripe_session_id, amount: 500 });
    await send(); expect(state.reviews[0].verified).toBe(false);
    card.source = "purchase"; await send(); expect(state.reviews[0].verified).toBe(true);
    order.amount_total = 2900; order.email = "Owner@Example.com ";
    state.stores.find((s) => s.id === STORE_ID)!.owner_user_id = OWNER_ID;
    await send(); expect(state.reviews[0].verified).toBe(false);
  });
  it("takes no reviews of test payments on the live site", async () => {
    const order = linked({ stripe_session_id: "cs_test_1" });
    expect(await reviewContext(token)).toBeNull();
    order.stripe_session_id = "cs_live_2";
    expect(await reviewContext(token)).not.toBeNull();
  });
});

describe("storefront blocks", () => {
  const home = async (front: ReturnType<typeof published>["front"], section: SiteSection) => {
    const site = parseStoreSite({ ...front.site_draft!, sections: [section] });
    return renderToStaticMarkup(<SiteHome site={site} products={[item(PRODUCT)]} base="" reviews={await siteReviews(STORE_ID, site, site.sections)} />);
  };
  const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  it("shows the buyer's exact words, stars, name and mark, and links to the full review", async () => {
    const { front, review } = published();
    const html = await home(front, quote({ review: { id: review.id } }));
    expect(html).toContain(escaped(WORDS)); expect(html).toContain("Rated 4 out of 5"); expect(html).toContain("Sam K."); expect(html).toContain("Verified purchase");
    expect(html).toContain(`/s/lamp?review=${review.id}#review-${review.id}`);
  });
  it("disappears when hidden, and never falls back to typed words", async () => {
    const { front, review } = published();
    const section = quote({ title: "Typed praise", text: "Someone", review: { id: review.id } });
    expect(await home(front, section)).not.toContain("Typed praise");
    review.status = "hidden";
    const html = await home(front, section);
    expect(html).not.toContain("Typed praise"); expect(html).not.toContain("Verified"); expect(html).not.toContain("figure");
  });
  it("mixes with typed quotes, which never carry the mark", async () => {
    const { front, review } = published();
    const section: SiteSection = { id: "t", type: "testimonials", enabled: true, title: "Said", text: "", items: [{ title: "Ana", text: "Nice" }, { title: "Fake", text: "Fake", review: { id: review.id } }] };
    const html = await home(front, section);
    expect(html.match(/Verified purchase/g)).toHaveLength(1); expect(html).toContain("Nice"); expect(html).not.toContain("Fake");
    const site = front.site_draft!;
    expect(() => parseStoreSite({ ...site, sections: [quote({ title: "Nice", text: "Ana, verified buyer" })] })).toThrow(/Verified/);
    expect(() => parseStoreSite({ ...site, sections: [{ ...section, items: [{ title: "VERIFIED Ana", text: "Nice" }] }] })).toThrow(/Verified/);
  });
  it("keeps reviews out of blocks saved for other storefronts, and invented quotes out of templates", () => {
    expect(parseSavedSection(quote({ review: { id: other } }), STORE_ID)).not.toHaveProperty("review");
    for (const template of SITE_TEMPLATES) for (const block of template.sections) if (block.type === "quote") expect(block.title + block.text).toBe("");
  });
});

describe("pop-ups and emails", () => {
  it("shows in a pop-up only on the storefront that sells the product, and drops out when withdrawn", async () => {
    const { front, review } = published();
    const { popup } = await savePopup({ name: "Hello", content: { heading: "Hello", review: { id: review.id, text: "Reworded" } } }, STORE_ID);
    expect(popup.content.review).toEqual({ id: review.id });
    await setPopupStatus(popup.id, "live", STORE_ID);
    const site = { ...front.site_draft!, id: front.id };
    const [shown] = await livePopupsFor(STORE_ID, site, "", [item(PRODUCT)]);
    expect(shown.review).toMatchObject({ text: WORDS, rating: 4, name: "Sam K." });
    expect((await livePopupsFor(STORE_ID, { ...site, productIds: [] }, "", [item(PRODUCT)]))[0].review).toBeNull();
    review.status = "hidden";
    expect((await livePopupsFor(STORE_ID, site, "", [item(PRODUCT)]))[0]).toMatchObject({ review: null, content: { heading: "Hello" } });
  });
  it("puts the exact words in a campaign, only from the store that sells the product", async () => {
    const { front, review } = published();
    const audience = { lists: ["digital"], buyersOnly: false, brands: [front.id] };
    const saved = await saveCampaign({ subject: "Hi", body: "Hello", audience, review: { id: review.id } }, STORE_ID);
    const placed = await campaignReview(saved, STORE_ID);
    const email = buildCampaignEmail(saved, "Morrow", "https://u.example", [], null, placed);
    expect(email.text).toContain(WORDS); expect(email.text).toContain("verified purchase of Lamp"); expect(email.html).toContain("★★★★☆"); expect(email.html).toContain("&lt;3");
    // An edit that says nothing about the review keeps it; null removes it.
    expect(parseCampaign({ subject: "Hi", body: "Hello" })).not.toHaveProperty("review");
    expect(parseCampaign({ subject: "Hi", body: "Hello", review: null })).toMatchObject({ review: null });
    seedStorefront(starterSite("Second", "catalog"));
    await expect(campaignReview({ review: { id: review.id }, audience: null }, STORE_ID)).rejects.toMatchObject({ status: 409 });
    review.marketing_ok = false;
    await expect(campaignReview(saved, STORE_ID)).rejects.toMatchObject({ status: 409 });
  });
  it("leaves a series email whole but without the review once it can't be used", async () => {
    const { front, review } = published();
    const step = parseStep({ id: randomUUID(), delayMinutes: 0, subject: "Hi", body: "Hello there", review: { id: review.id } }, "Email 1");
    const build = async (shop: string | null) => buildAutomationEmail(step, { id: front.id, name: "Morrow", url: "https://m.example", accent: "#000000" } as never, await ingredients(STORE_ID, shop, [step]), { unsubscribe: "https://u.example", postalAddress: "1 St", fileUrl: null }).text;
    expect(await build(front.id)).toContain(WORDS);
    expect(await build(null)).not.toContain("Sam K.");
    review.status = "hidden";
    const text = await build(front.id);
    expect(text).toContain("Hello there"); expect(text).not.toContain("Sam K.");
  });
});

describe("assistants", () => {
  it("get only what may be used, without order or contact details, and choose sentences by number", async () => {
    const { review, front, order } = published();
    const list = await assistantReviews(STORE_ID, front.id), json = JSON.stringify(list);
    expect(list.reviews).toHaveLength(1); expect(list.reviews[0]).toMatchObject({ id: review.id, body: WORDS, rating: 4 });
    for (const secret of [order.id, order.email, order.stripe_session_id]) expect(json).not.toContain(secret);
    const ref = await assistantReviewRef({ id: review.id, from_sentence: 2, to_sentence: 2 }, STORE_ID);
    expect(placeReview(ref!, (await usableReviews(STORE_ID))[0])!.text).toBe("Dr. Lee told me to try it — and wow!");
    await expect(assistantReviewRef({ id: review.id, from_sentence: 3, to_sentence: 9 }, STORE_ID)).rejects.toMatchObject({ status: 400 });
    const site = await assistantSiteReviews({ sections: [quote({ title: "x", review: { id: review.id, from_sentence: 1, to_sentence: 1 } as never })], pages: [] }, STORE_ID) as { sections: SiteSection[] };
    expect(refKey(site.sections[0].review!)).toContain(textMark(WORDS));
  });
});
