import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedOrder, seedProduct, seedStorefront, sendEmail, state } from "./fakes";

// Bringing shoppers back: the unfinished-checkout, after-purchase and win-back series, the one-a-day rule,
// clicks and results. The welcome series is covered by email-automations.test.ts.
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (task: () => unknown) => { void task(); } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: vi.fn(), delete: vi.fn() }) }));

import { GET as followUpRoute, POST as automationsRoute } from "../app/api/admin/automations/route";
import { POST as campaignsRoute } from "../app/api/admin/campaigns/route";
import { GET as clickRoute } from "../app/api/email-click/route";
import { askedInBag, bagSeriesOn, continueBag, startWaitingBags } from "../lib/bag-follow-up";
import { handleExpiredCart } from "../lib/bag-reminders";
import { runEmailAutomations, seriesSummaries } from "../lib/email-automations";
import type { SeriesKey } from "../lib/email-automations-shared";
import { forgetMarketingState } from "../lib/ses";
import { STORE_ID } from "../lib/store-config";
import { starterSite } from "../lib/store-site";
import { unsubscribe } from "../lib/subscribers";

const ORIGIN = "https://delivery.example.com", HOUR = 3_600_000, DAY = 24 * HOUR;
const post = (route: (req: Request) => Promise<Response>, path: string) => async (body: unknown) => {
  const response = await route(new Request(`${ORIGIN}${path}`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }));
  return { status: response.status, body: await response.json() };
};
const automations = post(automationsRoute, "/api/admin/automations"), campaigns = post(campaignsRoute, "/api/admin/campaigns");

type Sent = { Destination: { ToAddresses: string[] }; Content: { Simple: { Subject: { Data: string }; Body: { Html: { Data: string }; Text: { Data: string } }; Headers?: { Name: string; Value: string }[] } } };
let outbox: Sent[];
const amazon = async (input: Request | URL | string) => {
  const path = new URL(input instanceof Request ? input.url : String(input)).pathname.replace("/v2/email/", "");
  if (path === "account") return Response.json({ ProductionAccessEnabled: true, SendingEnabled: true, SendQuota: { MaxSendRate: 500 } });
  if (path !== "outbound-emails") throw new Error(`Unexpected request: ${path}`);
  outbox.push(await (input as Request).json());
  return Response.json({ MessageId: `m-${outbox.length}` });
};

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
const iso = (ago = 0) => new Date(Date.now() - ago).toISOString();
const to = () => outbox.map((m) => m.Destination.ToAddresses[0]);
const subjects = () => outbox.map((m) => m.Content.Simple.Subject.Data.replace(/^\[\w+\] /, ""));
const html = (at = -1) => outbox.at(at)!.Content.Simple.Body.Html.Data;

function shop(name = "Morrow", hostname = "morrow.example", ready = true) {
  const front = seedStorefront({ ...starterSite(name, "catalog"), productIds: ["mug", "tray", "lamp"] }, STORE_ID, true), domain = { id: randomUUID(), store_id: STORE_ID, storefront_id: front.id, product_id: null, hostname, status: "active", verification: [], checked_at: null, created_at: iso() };
  state.store_domains.push(domain as never);
  if (ready) state.email_senders.push({ id: randomUUID(), store_id: STORE_ID, storefront_id: front.id, domain_id: domain.id, domain: `mail.${hostname}`, from_name: name, from_local: "hello", reply_to: "owner@example.com", postal_address: "1 High Street\nLondon", status: "verified",
    pause_reason: null, records: [], auto_dns: false, tenant: `podstore-${front.id}`, checked_at: iso(), verified_at: iso(30 * DAY), paused_at: null, created_at: iso(), updated_at: "" });
  return front;
}
function person(email: string, front: { id: string }, overrides: Record<string, unknown> = {}) {
  const row = { id: randomUUID(), store_id: STORE_ID, email, marketing_consent: true, consented_at: iso(), unsubscribed_at: null, source: "newsletter", gift_product_id: null, storefront_id: front.id, unsubscribe_token: `tok${randomUUID().replace(/-/g, "")}`, download_count: 0, created_at: iso(), ...overrides };
  state.subscribers.push(row);
  return row;
}
const step = (overrides: Record<string, unknown> = {}) => ({ id: randomUUID(), delayMinutes: 0, subject: "Hello", previewText: "", body: "Hello there", buttonLabel: "", buttonUrl: "", productId: "", discountCode: "", fileProductId: "", ...overrides });
async function turnOn(front: { id: string }, series: SeriesKey, steps: unknown[], extra: Record<string, unknown> = {}) {
  expect(await automations({ action: "save", shop: front.id, series, steps, ...extra })).toMatchObject({ status: 200 });
  expect(await automations({ action: "switch", shop: front.id, series, enabled: true })).toMatchObject({ status: 200, body: { automation: { enabled: true, series } } });
}
/** A bag taken to checkout and left there. */
function bag(front: { id: string }, email: string | null, overrides: Record<string, unknown> = {}) {
  const id = randomUUID(), row = { id, store_id: STORE_ID, product_id: "mug", stripe_session_id: `cs_${id}`, currency: "usd", created_at: iso(), reminder_email: email, reminder_sent_at: null, marketing_asked_at: null, expired_at: null,
    cart_snapshot: { storefrontId: front.id, brand: "Morrow", lines: [{ productId: "mug", variantId: null, name: "Blue mug", label: null, quantity: 2, unitAmount: 1200 }] }, ...overrides };
  state.checkouts.push(row as never);
  return row;
}
const expire = (row: { id: string; stripe_session_id: string }) => handleExpiredCart({ id: row.stripe_session_id, payment_status: "unpaid", expires_at: Math.floor(Date.now() / 1000), metadata: { app: "veilcode-cart", checkout_id: row.id, store_id: STORE_ID } } as never);
const order = (front: { id: string }, email: string, overrides: Record<string, unknown> = {}) => {
  const id = randomUUID();
  return seedOrder({ id, email, product_id: "mug", stripe_session_id: `cs_${id}`, download_token_hash: id, cart_snapshot: { storefrontId: front.id, lines: [{ productId: "mug" }] } as never, ...overrides });
};
const reminders = () => sendEmail.mock.calls.filter(([m]) => /left something in your bag/.test((m as { subject: string }).subject)).length;
const BAG = [step({ delayMinutes: 240, subject: "Still thinking?" }), step({ delayMinutes: 1440, subject: "Last look" })];

beforeEach(() => {
  resetFakes();
  jar.clear(); jar.set("veilcode_owner", "owner-token"); outbox = [];
  vi.stubEnv("SES_ACCESS_KEY_ID", "AKIATEST"); vi.stubEnv("SES_SECRET_ACCESS_KEY", "secret"); vi.stubEnv("SES_EVENTS_TOPIC_ARN", "arn:aws:sns:eu-north-1:123456789012:podstore-email-events"); vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "true");
  vi.stubGlobal("fetch", amazon);
  forgetMarketingState();
  vi.useFakeTimers({ toFake: ["Date"] });
  state.workspace_apps.push({ store_id: STORE_ID, app_key: "email_automations", installed_at: "", installed_by: null });
  sendEmail.mockResolvedValue({ data: { id: "re_1" }, error: null });
  vi.spyOn(console, "error").mockImplementation(() => {}); vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("an unfinished checkout", () => {
  it("is followed up for someone who agreed, with their bag, and never reminded as well", async () => {
    const front = shop(); seedProduct({ id: "mug", slug: "mug", storefront_id: front.id });
    await turnOn(front, "checkout", BAG);
    const ana = person("ana@example.com", front), left = bag(front, ana.email);
    await askedInBag(STORE_ID, front.id, left.id, ana.email);
    await runEmailAutomations(); expect(outbox).toHaveLength(0);
    later(4 * HOUR + 1000); await runEmailAutomations(); await runEmailAutomations();
    expect(to()).toEqual(["ana@example.com"]);
    expect(html()).toContain("Blue mug"); expect(html()).toContain(encodeURIComponent(left.id));
    later(20 * HOUR); await expire(left);
    expect(reminders()).toBe(0);
    later(5 * HOUR); await runEmailAutomations();
    expect(subjects()).toEqual(["Still thinking?", "Last look"]);
  });

  it("stops as soon as they buy, even under another address or from a second checkout", async () => {
    const front = shop(); seedProduct({ id: "mug", slug: "mug", storefront_id: front.id });
    await turnOn(front, "checkout", BAG);
    const ana = person("ana@example.com", front), bo = person("bo@example.com", front), cy = person("cy@example.com", front);
    const one = bag(front, ana.email), two = bag(front, bo.email), three = bag(front, cy.email), again = bag(front, null);
    for (const [row, who] of [[one, ana], [two, bo], [three, cy]] as const) await askedInBag(STORE_ID, front.id, row.id, who.email);
    seedOrder({ email: "ana@example.com", product_id: "mug", stripe_session_id: "cs_elsewhere" });
    seedOrder({ email: "bo.work@example.com", product_id: "mug", stripe_session_id: two.stripe_session_id, download_token_hash: "b".repeat(64) });
    await continueBag(three.id, again.id, STORE_ID);
    seedOrder({ email: "cy.work@example.com", product_id: "mug", stripe_session_id: again.stripe_session_id, download_token_hash: "c".repeat(64) });
    later(5 * HOUR); await runEmailAutomations();
    expect(outbox).toHaveLength(0);
    expect(state.email_enrolments.map((e) => e.stop_reason)).toEqual(["purchased", "purchased", "purchased"]);
    later(20 * HOUR); await expire(one); expect(reminders()).toBe(0);
  });

  it("sends only the promised reminder to someone who asked for just that, subscriber or not", async () => {
    const front = shop(); seedProduct({ id: "mug", slug: "mug", storefront_id: front.id });
    await turnOn(front, "checkout", BAG);
    person("ana@example.com", front);
    const known = bag(front, "ana@example.com"), stranger = bag(front, "bo@example.com");
    later(25 * HOUR); await expire(known); await expire(stranger); await expire(known); await runEmailAutomations();
    expect(reminders()).toBe(2); expect(outbox).toHaveLength(0); expect(state.email_enrolments).toHaveLength(0);
    expect(state.subscribers).toHaveLength(1);
  });

  it("waits for a new address to be confirmed, and falls back to the reminder when it never is", async () => {
    const front = shop(); seedProduct({ id: "mug", slug: "mug", storefront_id: front.id });
    await turnOn(front, "checkout", BAG);
    const left = bag(front, "ana@example.com");
    await askedInBag(STORE_ID, front.id, left.id, "ana@example.com");
    const ana = state.subscribers.find((s) => s.email === "ana@example.com")!;
    expect(ana.marketing_consent).toBe(false); expect(state.email_enrolments).toHaveLength(0);
    later(25 * HOUR); await expire(left);
    expect(reminders()).toBe(1);
    // Confirming after the reminder went out doesn't start the series for the same bag.
    Object.assign(ana, { marketing_consent: true, consented_at: iso() });
    await startWaitingBags(STORE_ID, front.id, String(ana.id));
    expect(state.email_enrolments).toHaveLength(0);
  });

  it("starts from a confirmation the same day, counting from when they left", async () => {
    const front = shop(); seedProduct({ id: "mug", slug: "mug", storefront_id: front.id });
    await turnOn(front, "checkout", BAG);
    const left = bag(front, "ana@example.com");
    await askedInBag(STORE_ID, front.id, left.id, "ana@example.com");
    const ana = state.subscribers.find((s) => s.email === "ana@example.com")!;
    later(3 * HOUR); Object.assign(ana, { marketing_consent: true, consented_at: iso() });
    await startWaitingBags(STORE_ID, front.id, String(ana.id));
    await runEmailAutomations(); expect(outbox).toHaveLength(0);
    later(HOUR + 1000); await runEmailAutomations(); expect(outbox).toHaveLength(1);
  });

  it("hands the bag back to the reminder when the series was turned off before writing", async () => {
    const front = shop(); seedProduct({ id: "mug", slug: "mug", storefront_id: front.id });
    await turnOn(front, "checkout", BAG);
    const ana = person("ana@example.com", front), left = bag(front, ana.email);
    await askedInBag(STORE_ID, front.id, left.id, ana.email);
    await automations({ action: "switch", shop: front.id, series: "checkout", enabled: false });
    later(25 * HOUR); await expire(left); await expire(left);
    expect(reminders()).toBe(1); expect(state.email_enrolments[0]).toMatchObject({ status: "stopped", stop_reason: "reminder" });
    await automations({ action: "switch", shop: front.id, series: "checkout", enabled: true }); await runEmailAutomations();
    expect(outbox).toHaveLength(0);
  });

  it("offers the box only while the series can really write", async () => {
    const front = shop(), quiet = shop("Quiet", "quiet.example");
    expect(await bagSeriesOn(STORE_ID, front.id)).toBe(false);
    await turnOn(front, "checkout", BAG);
    expect(await bagSeriesOn(STORE_ID, front.id)).toBe(true);
    expect(await bagSeriesOn(STORE_ID, quiet.id)).toBe(false);
    expect(await bagSeriesOn(randomUUID(), front.id).catch(() => false)).toBe(false);
    state.email_senders[0].status = "paused";
    expect(await bagSeriesOn(STORE_ID, front.id)).toBe(false);
  });

  it.each(["purchase", "win_back"] as const)("offers the box while only the %s series is on, but not for a welcome alone", async (series) => {
    const front = shop();
    await turnOn(front, "signup", [step()]);
    expect(await bagSeriesOn(STORE_ID, front.id)).toBe(false);
    await turnOn(front, series, [step()], series === "win_back" ? { quietDays: 60 } : {});
    expect(await bagSeriesOn(STORE_ID, front.id)).toBe(true);
  });

  it("thanks a new buyer who ticked it, once they confirm, with only the after-purchase series on", async () => {
    const front = shop(); seedProduct({ id: "mug", slug: "mug", storefront_id: front.id });
    await turnOn(front, "purchase", [step({ subject: "Thank you" })]);
    const paid = bag(front, "ana@example.com");
    await askedInBag(STORE_ID, front.id, paid.id, "ana@example.com");
    seedOrder({ email: "ana@example.com", product_id: "mug", stripe_session_id: paid.stripe_session_id, cart_snapshot: paid.cart_snapshot as never });
    await runEmailAutomations(); expect(outbox).toHaveLength(0);
    const ana = state.subscribers.find((s) => s.email === "ana@example.com")!;
    Object.assign(ana, { marketing_consent: true, consented_at: iso() });
    await runEmailAutomations(); expect(to()).toEqual(["ana@example.com"]); expect(subjects()).toEqual(["Thank you"]);
  });
});

describe("after a purchase", () => {
  it("thanks buyers who agreed, shows what goes with their order, and leaves older orders alone", async () => {
    const front = shop();
    for (const id of ["mug", "tray", "lamp"]) seedProduct({ id, slug: id, name: `The ${id}`, storefront_id: front.id });
    const ana = person("ana@example.com", front, { consented_at: iso(DAY) });
    order(front, "old@example.com"); person("old@example.com", front);
    later(HOUR);
    await turnOn(front, "purchase", [step({ subject: "Thank you" }), step({ subject: "Goes with it", delayMinutes: 1440, productId: "auto" })]);
    order(front, ana.email); order(front, "stranger@example.com");
    await runEmailAutomations(); expect(to()).toEqual(["ana@example.com"]);
    later(DAY + HOUR); await runEmailAutomations();
    expect(subjects()).toEqual(["Thank you", "Goes with it"]);
    expect(html()).toContain("The tray"); expect(html()).toContain("The lamp"); expect(html()).not.toContain("The mug");
    // At most once a month for each buyer.
    order(front, ana.email); later(DAY * 2); await runEmailAutomations(); expect(outbox).toHaveLength(2);
  });
  it("waits for parcels to arrive and ends when the order is refunded", async () => {
    const front = shop(); seedProduct({ id: "mug", slug: "mug", storefront_id: front.id });
    await turnOn(front, "purchase", [step({ subject: "Thank you" }), step({ subject: "Tips", delayMinutes: 1440 })]);
    person("ana@example.com", front);
    const parcel = order(front, "ana@example.com", { kind: "physical", shipped_at: null, delivered_at: null });
    await runEmailAutomations(); expect(outbox).toHaveLength(0);
    Object.assign(parcel, { shipped_at: iso(), delivered_at: null }); later(3 * DAY); await runEmailAutomations(); expect(outbox).toHaveLength(0);
    Object.assign(parcel, { delivered_at: iso() }); await runEmailAutomations(); expect(subjects()).toEqual(["Thank you"]);
    parcel.refunded_amount = 100; later(DAY + HOUR); await runEmailAutomations();
    expect(outbox).toHaveLength(1); expect(state.email_enrolments[0]).toMatchObject({ status: "stopped", stop_reason: "cancelled" });
  });
});

describe("win back", () => {
  it("writes to people gone quiet, says how many before it starts, and stops when they buy", async () => {
    const front = shop(); seedProduct({ id: "mug", slug: "mug", storefront_id: front.id });
    person("quiet@example.com", front, { consented_at: iso(90 * DAY) }); person("new@example.com", front);
    person("left@example.com", front, { consented_at: iso(90 * DAY), marketing_consent: false, unsubscribed_at: iso() });
    const steps = [step({ subject: "Hello again" }), step({ subject: "One last hello", delayMinutes: 7 * 1440 })];
    expect((await automations({ action: "save", shop: front.id, series: "win_back", steps, quietDays: 5 })).status).toBe(400);
    const saved = await automations({ action: "save", shop: front.id, series: "win_back", steps, quietDays: 60 });
    expect(saved.body.automation ?? saved.body.saved).toBeTruthy();
    await runEmailAutomations(); expect(outbox).toHaveLength(0);
    expect((await automations({ action: "switch", shop: front.id, series: "win_back", enabled: true })).status).toBe(200);
    await runEmailAutomations(); expect(to()).toEqual(["quiet@example.com"]);
    seedOrder({ email: "quiet@example.com", product_id: "mug" });
    later(8 * DAY); await runEmailAutomations();
    expect(outbox).toHaveLength(1); expect(state.email_enrolments[0]).toMatchObject({ stop_reason: "purchased" });
  });
});

describe("one email a day", () => {
  const draft = { action: "save", subject: "News", body: "Hello" };
  it("holds across series and campaigns of one shop, and not across shops", async () => {
    const front = shop(), other = shop("Other", "other.example"); seedProduct({ id: "mug", slug: "mug", storefront_id: front.id });
    await turnOn(front, "win_back", [step({ subject: "Hello again" })]);
    const ana = person("ana@example.com", front, { consented_at: iso(90 * DAY) });
    await runEmailAutomations(); expect(outbox).toHaveLength(1);
    const { campaign } = (await campaigns(draft)).body;
    expect((await campaigns({ action: "send", id: campaign.id })).body).toMatchObject({ sentNow: 0, remaining: 1 });
    // The other shop is a different sender to them.
    state.subscriber_storefronts.push({ subscriber_id: ana.id, storefront_id: other.id, confirmed_at: iso(90 * DAY) } as never);
    await turnOn(other, "win_back", [step({ subject: "From the other shop" })]);
    await runEmailAutomations(); expect(subjects()).toEqual(["Hello again", "From the other shop"]);
    later(DAY + HOUR); expect((await campaigns({ action: "send", id: campaign.id })).body).toMatchObject({ remaining: 0 });
  });
  it("lets a waiting bag go first, and moves the other series to the next day", async () => {
    const front = shop(); seedProduct({ id: "mug", slug: "mug", storefront_id: front.id });
    const ana = person("ana@example.com", front, { consented_at: iso(90 * DAY) });
    await turnOn(front, "checkout", [BAG[0]]);
    const left = bag(front, ana.email); await askedInBag(STORE_ID, front.id, left.id, ana.email);
    await turnOn(front, "signup", [step({ subject: "Welcome" })]);
    state.email_enrolments.push({ id: randomUUID(), store_id: STORE_ID, automation_id: state.email_automations.find((a) => a.trigger === "signup")!.id, subscriber_id: ana.id, occurrence: "once", status: "active", stop_reason: null, next_send_at: iso(), claimed_until: null, created_at: iso() });
    await runEmailAutomations(); expect(outbox).toHaveLength(0);
    later(4 * HOUR + 1000); await runEmailAutomations(); expect(subjects()).toEqual(["Still thinking?"]);
    later(23 * HOUR); await runEmailAutomations(); expect(outbox).toHaveLength(1);
    later(2 * HOUR); await runEmailAutomations(); expect(subjects()).toEqual(["Still thinking?", "Welcome"]);
  });
});

describe("leaving, clicking and counting", () => {
  it("stops every series the moment they unsubscribe, and says which email they left from", async () => {
    const front = shop(); seedProduct({ id: "mug", slug: "mug", storefront_id: front.id });
    const ana = person("ana@example.com", front, { consented_at: iso(90 * DAY) });
    await turnOn(front, "win_back", [step({ subject: "Hello again" }), step({ subject: "Again", delayMinutes: 1440 })]);
    await runEmailAutomations();
    const leave = new URL(outbox[0].Content.Simple.Headers!.find((h) => h.Name === "List-Unsubscribe")!.Value.slice(1, -1));
    await unsubscribe(leave.searchParams.get("token")!, leave.searchParams.get("e")!);
    expect(state.email_enrolments[0]).toMatchObject({ status: "stopped", stop_reason: "unsubscribed" });
    expect(state.email_sends[0].unsubscribed_at).toBeTruthy();
    const left = bag(front, ana.email); await turnOn(front, "checkout", BAG); await askedInBag(STORE_ID, front.id, left.id, ana.email);
    later(3 * DAY); await runEmailAutomations(); expect(outbox).toHaveLength(1);
    expect((await seriesSummaries(STORE_ID, [front.id])).get(front.id)!.find((s) => s.series === "win_back")).toMatchObject({ enabled: true, results: { sent: 1, clicked: 0, unsubscribed: 1, orders: 0 } });
  });
  it("sends nothing more from any of the four series, or a campaign, once they unsubscribe", async () => {
    const front = shop(); seedProduct({ id: "mug", slug: "mug", storefront_id: front.id });
    const ana = person("ana@example.com", front, { consented_at: iso(90 * DAY) }), bo = person("bo@example.com", front);
    await turnOn(front, "win_back", [step({ subject: "Hello again" }), step({ subject: "Again", delayMinutes: 1440 })]);
    await runEmailAutomations(); expect(to()).toEqual([ana.email]);
    const leave = new URL(outbox[0].Content.Simple.Headers!.find((h) => h.Name === "List-Unsubscribe")!.Value.slice(1, -1));
    await unsubscribe(leave.searchParams.get("token")!, leave.searchParams.get("e")!);
    for (const [series, steps] of [["signup", [step({ subject: "Welcome" })]], ["checkout", BAG], ["purchase", [step({ subject: "Thank you" })]]] as const) await turnOn(front, series, [...steps]);
    // Everything that would start each series for someone who still agrees: here, Bo.
    for (const who of [ana, bo]) { const left = bag(front, who.email); await askedInBag(STORE_ID, front.id, left.id, who.email); }
    later(5 * HOUR); await runEmailAutomations();
    for (const who of [ana, bo]) order(front, who.email);
    for (let day = 0; day < 4; day++) { later(DAY + HOUR); await runEmailAutomations(); }
    const { campaign } = (await campaigns({ action: "save", subject: "News", body: "Hello" })).body;
    later(DAY + HOUR); await campaigns({ action: "send", id: campaign.id });
    expect(to().filter((email) => email === ana.email)).toHaveLength(1);
    expect(subjects()).toEqual(["Hello again", "Still thinking?", "Thank you", "News"]);
  });
  it("counts a reader's click once, sends them on, and refuses links that aren't ours", async () => {
    const front = shop(); person("ana@example.com", front, { consented_at: iso(90 * DAY) });
    await turnOn(front, "win_back", [step({ buttonLabel: "Shop", buttonUrl: "https://morrow.example/shop?a=1&b=2" })]);
    await runEmailAutomations();
    const links = [...html().matchAll(/href="([^"]+)"/g)].map((m) => m[1].replaceAll("&amp;", "&"));
    expect(links.filter((l) => l.includes("/unsubscribe")).length).toBeGreaterThan(0);
    const link = links.find((l) => l.includes("/api/email-click") && l.includes("shop%3F"))!;
    const open = (url: string, agent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1") => clickRoute(new Request(url, { headers: { "user-agent": agent } }));
    expect((await open(link, "Slackbot-LinkExpanding 1.0")).status).toBe(303);
    expect(state.email_sends[0].clicked_at).toBeFalsy();
    const sent = await open(link);
    expect(sent.headers.get("location")).toMatch(/^https:\/\/morrow\.example\/shop\?a=1&b=2/);
    const first = state.email_sends[0].clicked_at; expect(first).toBeTruthy();
    later(HOUR); await open(link); expect(state.email_sends[0].clicked_at).toBe(first);
    const forged = new URL(link); forged.searchParams.set("u", "https://evil.example/");
    expect((await open(forged.toString())).headers.get("location")).not.toContain("evil");
  });
});

describe("what a merchant can switch on", () => {
  const code = (overrides: Record<string, unknown>) => state.discount_codes.push({ id: randomUUID(), store_id: STORE_ID, code: "HELLO10", percent_off: 10, amount_off: null, currency: null, max_redemptions: null, expires_at: null, active: true, created_at: "", ...overrides } as never);
  it("starts with four drafts, all off", async () => {
    const front = shop(), list = (await seriesSummaries(STORE_ID, [front.id])).get(front.id)!;
    expect(list.map((s) => [s.series, s.saved, s.enabled])).toEqual([["signup", false, false], ["checkout", false, false], ["purchase", false, false], ["win_back", false, false]]);
  });
  it("only takes a discount that is a real code of that shop, and matches what the email says", async () => {
    const front = shop(), other = shop("Other", "other.example");
    code({ code: "OTHERS", scope: "storefront", storefront_id: other.id }); code({});
    const tries: [Record<string, unknown>, RegExp][] = [[{ body: "Take 15% off today" }, /no discount code is chosen/], [{ body: "Take 15% off with {code}", discountCode: "HELLO10" }, /takes 10% off/], [{ body: "Use {code}", discountCode: "OTHERS" }, /./], [{ body: "Use {code}", discountCode: "MADEUP" }, /./]];
    for (const [content, why] of tries) {
      await automations({ action: "save", shop: front.id, series: "win_back", steps: [step(content)] });
      const answer = await automations({ action: "switch", shop: front.id, series: "win_back", enabled: true });
      expect(answer.status, JSON.stringify(content)).toBe(409); expect(answer.body.error).toMatch(why);
    }
    await turnOn(front, "win_back", [step({ body: "Take 10% off with {code}", discountCode: "HELLO10" })]);
  });
  it("tells sign-up forms which series follow, for this workspace's shops only", async () => {
    const front = shop(), quiet = shop("Quiet", "quiet.example", false), theirs = seedStorefront(starterSite("Theirs", "catalog"), randomUUID(), true);
    await turnOn(front, "signup", [step()]);
    const { shops } = await (await followUpRoute()).json();
    expect(shops[front.id]).toMatchObject({ canSend: true, on: ["signup"] }); expect(shops[quiet.id]).toMatchObject({ canSend: false, on: [] });
    expect(shops[theirs.id]).toBeUndefined();
    expect((await automations({ action: "save", shop: theirs.id, series: "signup", steps: [step()] })).status).toBeGreaterThanOrEqual(400);
  });
});
