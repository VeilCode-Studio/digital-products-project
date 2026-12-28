import { generateKeyPairSync, createSign, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OWNER_ID, resetFakes, seedOrder, seedProduct, seedStorefront, sendBatch, sendEmail, signUrl, state } from "./fakes";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (task: () => unknown) => { void task(); } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: vi.fn(), delete: vi.fn() }) }));
const dns = vi.hoisted(() => ({ resolveTxt: vi.fn(async () => { throw new Error("none"); }), resolveMx: vi.fn(async () => []), resolveCname: vi.fn(async (name: string): Promise<string[]> => (void name, [])),
  resolveSoa: vi.fn(async (name: string): Promise<unknown> => { throw new Error(name); }), resolve4: vi.fn(async (name: string): Promise<string[]> => { throw Object.assign(new Error(name), { code: "ENOTFOUND" }); }) }));
vi.mock("node:dns/promises", () => ({ ...dns, default: dns }));

import { POST as automationsRoute } from "../app/api/admin/automations/route";
import { POST as senderRoute } from "../app/api/admin/email-sender/route";
import { POST as campaignsRoute } from "../app/api/admin/campaigns/route";
import { POST as webhook } from "../app/api/webhooks/ses/route";
import { GET as fileRoute } from "../app/api/email-file/route";
import { GET as cron } from "../app/api/cron/email-automations/route";
import { enrolSignup, nextStep, runEmailAutomations } from "../lib/email-automations";
import { bodyEditorHtml, bodyText, literal, literalLine, parseBody } from "../lib/email-rich-text";
import { checkSender, recordsFound, reputationBad, websiteRecords } from "../lib/email-senders";
import { dailyLimit, describeDelay, joinDelay, senderStage, splitDelay, type AutomationStep, type EmailSender, type SenderRecord } from "../lib/email-automations-shared";
import { forgetMarketingState } from "../lib/ses";
import { confirmNewsletter, unsubscribe } from "../lib/subscribers";
import { hashToken } from "../lib/tokens";
import { starterSite } from "../lib/store-site";
import { manageStoreSite } from "../lib/storefronts";
import { liveProducts } from "../lib/site-products";
import { STORE_ID } from "../lib/store-config";

const ORIGIN = "https://delivery.example.com", TOPIC = "arn:aws:sns:eu-north-1:123456789012:podstore-email-events";
const post = (route: (req: Request) => Promise<Response>, path: string) => async (body: unknown) => {
  const response = await route(new Request(`${ORIGIN}${path}`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }));
  return { status: response.status, body: await response.json() };
};
const automations = post(automationsRoute, "/api/admin/automations"), senders = post(senderRoute, "/api/admin/email-sender"), campaigns = post(campaignsRoute, "/api/admin/campaigns");

type Sent = { FromEmailAddress: string; Destination: { ToAddresses: string[] }; ReplyToAddresses: string[]; TenantName: string; EmailTags?: { Value: string }[];
  Content: { Simple: { Subject: { Data: string }; Body: { Html: { Data: string }; Text: { Data: string } }; Headers?: { Name: string; Value: string }[] } } };
let outbox: Sent[], identity: { verified: boolean } | null, refuse: { status: number; code: string } | "network" | null, calls: string[];
/** Sending domains the email service hasn't verified, whatever it says of the others. */
const unverified = new Set<string>();
const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = keys.publicKey.export({ type: "spki", format: "pem" }) as string;

/** Amazon SES and SNS, as far as the app uses them. */
const amazon = async (input: Request | URL | string) => {
  const url = new URL(input instanceof Request ? input.url : String(input)), method = input instanceof Request ? input.method : "GET";
  if (url.hostname === "sns.eu-north-1.amazonaws.com") { calls.push(`sns ${url.pathname}`); return new Response(pem); }
  if (url.hostname !== "email.eu-north-1.amazonaws.com") throw new Error(`Unexpected request: ${url.host}`);
  const path = url.pathname.replace("/v2/email/", "");
  calls.push(`${method} ${path}`);
  if (path === "account") return Response.json({ ProductionAccessEnabled: true, SendingEnabled: true, SendQuota: { MaxSendRate: 500 } });
  if (path === "outbound-emails") {
    if (refuse === "network") throw new TypeError("reset");
    if (refuse) return Response.json({ message: "no" }, { status: refuse.status, headers: { "x-amzn-errortype": refuse.code } });
    outbox.push(await (input as Request).json());
    return Response.json({ MessageId: `m-${outbox.length}` });
  }
  if (method === "GET" && [...unverified].some((domain) => path === `identities/${domain}`)) return Response.json({ VerifiedForSendingStatus: false, DkimAttributes: { Status: "PENDING", Tokens: ["one"], SigningHostedZone: "dkim.eu.amazonses.com" } });
  if (method === "GET" && path.startsWith("identities/")) return identity
    ? Response.json({ VerifiedForSendingStatus: identity.verified, DkimAttributes: { Status: identity.verified ? "SUCCESS" : "PENDING", Tokens: ["one", "two", "three"], SigningHostedZone: "dkim.eu.amazonses.com" } })
    : Response.json({}, { status: 404, headers: { "x-amzn-errortype": "NotFoundException" } });
  if (path === "identities") identity = { verified: false };
  return Response.json({});
};

function shop(name = "Morrow", hostname = "morrow.example") {
  const front = seedStorefront(starterSite(name, "catalog"), STORE_ID, true);
  const domain = { id: randomUUID(), store_id: STORE_ID, storefront_id: front.id, product_id: null, hostname, status: "active", verification: [], checked_at: null, created_at: new Date().toISOString() };
  state.store_domains.push(domain as never);
  return { front, domain };
}
function sender(front: { id: string }, domain: { id: string; hostname: string }, overrides: Partial<EmailSender> = {}) {
  const row = { id: randomUUID(), store_id: STORE_ID, storefront_id: front.id, domain_id: domain.id, domain: `mail.${domain.hostname}`, from_name: "Morrow", from_local: "hello", reply_to: "owner@example.com",
    postal_address: "1 High Street\nLondon", status: "verified", pause_reason: null, records: [{ type: "TXT", name: "x", value: "y" }], auto_dns: false, tenant: `podstore-${front.id}`, checked_at: new Date().toISOString(),
    verified_at: new Date(Date.now() - 30 * 86_400_000).toISOString(), paused_at: null, created_at: new Date().toISOString(), updated_at: "", ...overrides };
  state.email_senders.push(row);
  return row as EmailSender;
}
function person(email: string, front: { id: string } | null, overrides: Record<string, unknown> = {}) {
  const row = { id: randomUUID(), store_id: STORE_ID, email, marketing_consent: true, consented_at: new Date().toISOString(), unsubscribed_at: null, source: "newsletter", gift_product_id: null, storefront_id: front?.id ?? null,
    unsubscribe_token: `tok${randomUUID().replace(/-/g, "")}`, download_count: 0, created_at: new Date().toISOString(), ...overrides };
  state.subscribers.push(row);
  return row;
}
const step = (overrides: Record<string, unknown> = {}) => ({ id: randomUUID(), delayMinutes: 0, subject: "Welcome to {shop}", previewText: "", body: "Hello there", buttonLabel: "", buttonUrl: "", productId: "", discountCode: "", fileProductId: "", ...overrides });
/** A shop with a verified sender and a switched-on series. */
async function running(steps = [step(), step({ subject: "Second", delayMinutes: 1440 })], extra: Record<string, unknown> = {}) {
  const { front, domain } = shop(), from = sender(front, domain);
  expect((await automations({ action: "save", shop: front.id, steps, ...extra })).status).toBe(200);
  expect(await automations({ action: "switch", shop: front.id, enabled: true })).toMatchObject({ status: 200, body: { automation: { enabled: true } } });
  return { front, domain, from, steps };
}
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

beforeEach(() => {
  resetFakes();
  dns.resolve4.mockReset(); dns.resolveCname.mockReset(); dns.resolveSoa.mockReset();
  jar.clear(); jar.set("veilcode_owner", "owner-token");
  unverified.clear(); outbox = []; calls = []; refuse = null; identity = { verified: true };
  vi.stubEnv("SES_ACCESS_KEY_ID", "AKIATEST"); vi.stubEnv("SES_SECRET_ACCESS_KEY", "secret"); vi.stubEnv("SES_EVENTS_TOPIC_ARN", TOPIC); vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "true");
  vi.stubGlobal("fetch", amazon);
  forgetMarketingState();
  vi.useFakeTimers({ toFake: ["Date"] });
  state.workspace_apps.push({ store_id: STORE_ID, app_key: "email_automations", installed_at: "", installed_by: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("a welcome series", () => {
  it("sends each email once, at its own time, from the shop's own domain", async () => {
    const { front } = await running(), ana = person("ana@example.com", front);
    await enrolSignup(STORE_ID, front.id, ana.id);
    await runEmailAutomations(); await runEmailAutomations();
    expect(outbox).toHaveLength(1);
    const first = outbox[0], mail = first.Content.Simple;
    expect(first).toMatchObject({ FromEmailAddress: "Morrow <hello@mail.morrow.example>", ReplyToAddresses: ["owner@example.com"], Destination: { ToAddresses: ["ana@example.com"] }, TenantName: `podstore-${front.id}` });
    expect(mail.Subject.Data).toContain("Welcome to Morrow");
    for (const body of [mail.Body.Html.Data, mail.Body.Text.Data]) { expect(body).toContain("1 High Street, London"); expect(body).toContain(ana.unsubscribe_token); expect(body).not.toMatch(/podstore|veilcode/i); }
    expect(mail.Headers).toContainEqual({ Name: "List-Unsubscribe-Post", Value: "List-Unsubscribe=One-Click" });
    later(23 * 3_600_000); await runEmailAutomations();
    expect(outbox).toHaveLength(1);
    later(2 * 3_600_000); await runEmailAutomations(); await runEmailAutomations();
    expect(outbox.map((m) => m.Content.Simple.Subject.Data.replace(/^\[\w+\] /, ""))).toEqual(["Welcome to Morrow", "Second"]);
    expect(state.email_enrolments[0]).toMatchObject({ status: "finished" });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("starts when a sign-up is confirmed, never twice, and stops on unsubscribing", async () => {
    const { front } = await running();
    const token = "t".repeat(43);
    const ana = person("ana@example.com", front, { marketing_consent: false, consented_at: null, confirm_token_hash: hashToken(token), confirm_expires_at: new Date(Date.now() + 1e6).toISOString() });
    await confirmNewsletter(token);
    await runEmailAutomations();
    expect(outbox).toHaveLength(1);
    await unsubscribe(ana.unsubscribe_token);
    later(2 * 86_400_000); await runEmailAutomations();
    expect(outbox).toHaveLength(1);
    expect(state.email_enrolments[0]).toMatchObject({ status: "stopped", stop_reason: "unsubscribed" });
    Object.assign(state.subscribers[0], { marketing_consent: true, unsubscribed_at: null });
    await enrolSignup(STORE_ID, front.id, ana.id); await runEmailAutomations();
    expect(state.email_enrolments).toHaveLength(1);
    expect(outbox).toHaveLength(1);
  });

  it("only starts for the shop that was joined, with the app installed and the series on", async () => {
    const { front } = await running(), other = shop("Other", "other.example"), ana = person("ana@example.com", other.front);
    await enrolSignup(STORE_ID, other.front.id, ana.id);
    await enrolSignup(STORE_ID, null, ana.id);
    expect(state.email_enrolments).toHaveLength(0);
    state.workspace_apps = [];
    await enrolSignup(STORE_ID, front.id, ana.id);
    expect(state.email_enrolments).toHaveLength(0);
  });

  it("stops when they buy from that shop, if asked to", async () => {
    const { front } = await running(undefined, { stopOnPurchase: true }), ana = person("ana@example.com", front), bo = person("bo@example.com", front);
    seedProduct({ id: "bag", slug: "bag", storefront_id: front.id }); seedProduct({ id: "loose", slug: "loose" });
    await enrolSignup(STORE_ID, front.id, ana.id); await enrolSignup(STORE_ID, front.id, bo.id);
    await runEmailAutomations();
    later(3_600_000);
    seedOrder({ email: "Ana@Example.com", product_id: "bag" }); seedOrder({ email: "bo@example.com", product_id: "loose", stripe_session_id: "cs_2", download_token_hash: "b".repeat(64) });
    later(86_400_000); await runEmailAutomations();
    expect(outbox.slice(2).map((m) => m.Destination.ToAddresses[0])).toEqual(["bo@example.com"]);
    expect(state.email_enrolments.find((e) => e.subscriber_id === ana.id)).toMatchObject({ status: "stopped", stop_reason: "purchased" });
  });

  it("never repeats an email after a reorder or an unclear answer, and retries one that was refused", async () => {
    const { front, steps } = await running(), ana = person("ana@example.com", front);
    refuse = { status: 429, code: "TooManyRequestsException" };
    await enrolSignup(STORE_ID, front.id, ana.id); await runEmailAutomations();
    expect(state.email_sends).toHaveLength(0);
    refuse = "network"; later(10 * 60_000); await runEmailAutomations();
    expect(state.email_sends).toHaveLength(1);
    refuse = null; later(60 * 60_000); await runEmailAutomations();
    expect(outbox).toHaveLength(0);
    expect((await automations({ action: "save", shop: front.id, steps: [steps[1], steps[0]] })).status).toBe(200);
    later(3 * 86_400_000); await runEmailAutomations();
    // The email they had is now last, so there is nothing after it.
    expect(outbox).toHaveLength(0);
    expect(state.email_enrolments[0]).toMatchObject({ status: "finished" });
  });

  it("shows a product that belongs to the shop, and holds the email once the shop stops selling it", async () => {
    const bag = seedProduct({ name: "Corduroy Bag", slug: "bag" });
    const site = { ...starterSite("Morrow", "catalog"), productIds: [bag.id] }, front = seedStorefront(site, STORE_ID, true);
    Object.assign(bag, { storefront_id: front.id });
    const domain = { id: randomUUID(), store_id: STORE_ID, storefront_id: front.id, product_id: null, hostname: "morrow.example", status: "active", verification: [], checked_at: null, created_at: new Date().toISOString() };
    state.store_domains.push(domain as never);
    sender(front, domain);
    const saved = await automations({ action: "save", shop: front.id, steps: [step({ productId: bag.id })] });
    expect(saved.body.automation.steps[0].problem).toBeNull();
    expect((await automations({ action: "preview", shop: front.id, step: step({ productId: bag.id }) })).body.html).toContain("Corduroy Bag");
    expect((await automations({ action: "switch", shop: front.id, enabled: true })).status).toBe(200);
    expect((await liveProducts(STORE_ID)).map((p) => p.id)).toContain(bag.id);
    front.site_published = { ...front.site_published!, productIds: [] };
    expect((await liveProducts(STORE_ID)).map((p) => p.id)).not.toContain(bag.id);
    expect((await automations({ action: "save", shop: front.id, steps: [step({ productId: bag.id })] })).status).toBe(409);
  });

  it("holds an email whose discount code has died instead of sending it broken", async () => {
    state.discount_codes.push({ id: "d", store_id: STORE_ID, code: "HELLO10", percent_off: 10, amount_off: null, currency: null, max_redemptions: null, expires_at: null, active: true, created_at: "" });
    const { front } = await running([step({ body: "Use {code}", discountCode: "HELLO10" })]), ana = person("ana@example.com", front);
    state.discount_codes[0].active = false;
    await enrolSignup(STORE_ID, front.id, ana.id); await runEmailAutomations();
    expect(outbox).toHaveLength(0);
    state.discount_codes[0].active = true;
    later(7 * 3_600_000); await runEmailAutomations();
    expect(outbox[0].Content.Simple.Body.Html.Data).toContain("10% off with code");
    expect(outbox[0].Content.Simple.Body.Text.Data).toContain("Use HELLO10");
  });

  it("gives a file through a private, counted link", async () => {
    seedProduct({ id: "guide", slug: "guide", name: "Guide", storage_path: "files/guide.pdf", download_filename: "guide.pdf" });
    signUrl.mockResolvedValue({ data: { signedUrl: "https://files.example/signed" }, error: null });
    const { front } = await running([step({ fileProductId: "guide" })]), ana = person("ana@example.com", front);
    await enrolSignup(STORE_ID, front.id, ana.id); await runEmailAutomations();
    const link = /https:\S*\/api\/email-file\?token=[\w-]{43}/.exec(outbox[0].Content.Simple.Body.Text.Data)![0];
    expect(JSON.stringify(state.email_sends)).not.toContain(new URL(link).searchParams.get("token"));
    for (let i = 0; i < 5; i++) expect((await fileRoute(new Request(link))).headers.get("location")).toBe("https://files.example/signed");
    expect((await fileRoute(new Request(link))).headers.get("location")).not.toContain("files.example");
  });

  it("keeps to the daily limit, and sends nothing without a verified domain", async () => {
    const { front, from } = await running([step()]), row = state.email_senders[0];
    row.verified_at = new Date().toISOString();
    for (let i = 0; i < 100; i++) state.email_sends.push({ id: randomUUID(), sender_id: from.id, created_at: new Date().toISOString(), status: "sent" });
    const ana = person("ana@example.com", front);
    await enrolSignup(STORE_ID, front.id, ana.id); await runEmailAutomations();
    expect(outbox).toHaveLength(0);
    row.status = "pending"; later(26 * 3_600_000); await runEmailAutomations();
    expect(outbox).toHaveLength(0);
    row.status = "verified"; await runEmailAutomations();
    expect(outbox).toHaveLength(1);
  });

  it("refuses to switch on, or send a test, without a working sender", async () => {
    const { front, domain } = shop();
    await automations({ action: "save", shop: front.id, steps: [step()] });
    expect((await automations({ action: "switch", shop: front.id, enabled: true })).body.error).toMatch(/own verified domain/);
    expect((await automations({ action: "test", shop: front.id, step: step() })).status).toBe(409);
    sender(front, domain);
    await automations({ action: "save", shop: front.id, steps: [step({ body: "[Write two sentences]" })] });
    expect((await automations({ action: "switch", shop: front.id, enabled: true })).body.error).toMatch(/fill in/);
    expect((await automations({ action: "test", shop: front.id, step: step() })).status).toBe(200);
    expect(outbox[0].FromEmailAddress).toContain("@mail.morrow.example");
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("keeps other workspaces' shops out, and previews safely", async () => {
    const theirs = seedStorefront(starterSite("Theirs", "catalog"), randomUUID(), true);
    for (const action of ["save", "switch", "preview", "test"]) expect((await automations({ action, shop: theirs.id, steps: [step()], step: step(), enabled: true })).status).toBe(404);
    const { front } = shop();
    const { body } = await automations({ action: "preview", shop: front.id, step: step({ body: "<script>x</script>", subject: "" }) });
    expect(body.html).toContain("&lt;script&gt;");
    expect((await automations({ action: "save", shop: front.id, steps: [step({ buttonLabel: "Go", buttonUrl: "javascript:alert(1)" })] })).status).toBe(400);
  });

  it("keeps formatting, preview text and half-written buttons, but only sends what is whole", async () => {
    const { front, domain } = shop();
    sender(front, domain);
    const rich = step({ previewText: "News from {shop}", body: "## Hello\n\n**Bold** and _soft_ at {shop} <b>x</b>\n\n- one\n- [two](https://morrow.example/a?b=1&c=2)\n\n[bad](javascript:alert)", buttonLabel: "Shop" });
    const saved = await automations({ action: "save", shop: front.id, steps: [rich] });
    expect(saved.body.automation.steps[0]).toMatchObject({ previewText: "News from {shop}", body: rich.body, buttonLabel: "Shop", problem: "The button needs a link." });
    expect((await automations({ action: "switch", shop: front.id, enabled: true })).status).toBe(409);
    const { html } = (await automations({ action: "preview", shop: front.id, step: rich })).body;
    expect(html).toContain("News from Morrow</div>");
    expect(html).toMatch(/<h2[^>]*>Hello<\/h2>/); expect(html).toContain("<b>Bold</b> and <i>soft</i> at Morrow &lt;b&gt;x&lt;/b&gt;");
    expect(html).toMatch(/<li[^>]*><a href="https:\/\/morrow.example\/a\?b=1&amp;c=2"/);
    expect(html).not.toContain('href="javascript');
    expect((await automations({ action: "save", shop: front.id, steps: [step({ previewText: "x".repeat(151) })] })).status).toBe(400);
  });

  it("answers a draft saving itself with only what changed, and still names what is wrong", async () => {
    const { front } = shop();
    const whole = step(), gone = step({ discountCode: "NOPE" }), file = step({ fileProductId: "prod_missing" });
    await automations({ action: "save", shop: front.id, steps: [whole] });
    const { status, body } = await automations({ action: "save", shop: front.id, steps: [{ ...whole, subject: "New subject" }, gone, file], quiet: true });
    expect(status).toBe(200);
    expect(body.automation).toBeUndefined();
    expect(body.saved).toMatchObject({ enabled: false, problems: { [whole.id]: null, [gone.id]: "The code NOPE no longer exists.", [file.id]: "The file it sends is no longer available." } });
    expect(Date.parse(body.saved.updatedAt)).toBeGreaterThan(0);
    // The full read agrees with what was stored.
    const again = await automations({ action: "save", shop: front.id, steps: [{ ...whole, subject: "New subject" }, gone, file] });
    expect(again.body.automation.steps.map((s: { subject: string; problem: string | null }) => [s.subject, s.problem])[0]).toEqual(["New subject", null]);
    expect(again.body.automation.steps[1].problem).toBe("The code NOPE no longer exists.");
  });

  it("stops for good when its storefront is deleted, even if the series is still marked as on", async () => {
    const { front } = await running();
    await enrolSignup(STORE_ID, front.id, person("ana@example.com", front).id);
    await manageStoreSite(STORE_ID, OWNER_ID, { action: "delete", storefrontId: front.id, revision: front.revision, confirm_name: "Morrow" });
    expect(state.email_automations[0].enabled).toBe(false);
    state.email_automations[0].enabled = true;
    await runEmailAutomations();
    expect(outbox).toHaveLength(0);
  });

  it("caps runaway saves and previews without stopping normal work", async () => {
    const { front } = shop(), steps = [step()];
    for (const [action, limit] of [["save", 120], ["preview", 240]] as const) {
      const ask = () => automations({ action, shop: front.id, steps, step: steps[0], quiet: true });
      state.rateLimitHits.clear();
      expect((await ask()).status).toBe(200);
      for (const key of state.rateLimitHits.keys()) state.rateLimitHits.set(key, limit - 1);
      expect((await ask()).status).toBe(200);
      expect((await ask()).status).toBe(429);
    }
  });

  it("reads typed marks back as they were typed", () => {
    for (const typed of ["2 * 3 * 4", "my_shop_name", "C++ and ++", "a ~~ b", "\\ [x](https://a.example)", "- not a list", "1. not a list", "## no"]) {
      const kept = literalLine(literal(typed));
      expect(bodyText(parseBody(kept), (t) => t)).toEqual([typed]);
    }
    expect(bodyEditorHtml("1. a\n2. b\n\ntext\nmore")).toBe("<ol><li>a</li><li>b</li></ol><p>text<br>more</p>");
  });

  it("has a job that only the scheduler can run", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    expect((await cron(new Request(`${ORIGIN}/api/cron/email-automations`))).status).toBe(401);
    expect((await cron(new Request(`${ORIGIN}/api/cron/email-automations`, { headers: { authorization: "Bearer s3cret" } }))).status).toBe(200);
  });
});

describe("a shop's sending address", () => {
  const form = { action: "save", fromName: "Morrow", fromLocal: "Hello", replyTo: "owner@example.com", postalAddress: "1 High Street\nLondon" };
  it("is registered on a subdomain of its own domain, then verified", async () => {
    identity = null;
    const { front, domain } = shop("Morrow", "www.morrow.example");
    const saved = await senders({ ...form, shop: front.id, domainId: domain.id });
    expect(saved).toMatchObject({ status: 200, body: { sender: { status: "pending", address: "hello@mail.morrow.example", auto_dns: false } } });
    expect(saved.body.sender.tenant).toBeUndefined();
    expect(saved.body.sender.records.map((r: { type: string; name: string }) => `${r.type} ${r.name}`)).toEqual([
      "CNAME one._domainkey.mail.morrow.example", "CNAME two._domainkey.mail.morrow.example", "CNAME three._domainkey.mail.morrow.example",
      "MX bounce.mail.morrow.example", "TXT bounce.mail.morrow.example", "TXT _dmarc.mail.morrow.example"]);
    expect(calls.filter((c) => c === "POST tenants/resources")).toHaveLength(2);
    identity = { verified: true };
    expect((await senders({ action: "check", shop: front.id })).body.sender.status).toBe("verified");
  });
  it("puts the shop's own website record first when only a catch-all keeps it online", async () => {
    identity = null;
    const { front, domain } = shop("Morrow", "morrow.brand.example");
    (domain as { verification: unknown[] }).verification = [{ type: "CNAME", name: "morrow.brand.example", value: "abc.vercel-dns-017.com." }];
    // *.brand.example answers for every name nobody has set up.
    dns.resolve4.mockImplementation(async (name) => { if (name.endsWith(".brand.example")) return ["192.0.2.1"]; throw Object.assign(new Error(name), { code: "ENOTFOUND" }); });
    dns.resolveCname.mockImplementation(async (name) => (name.endsWith(".brand.example") && !name.includes("_domainkey") ? ["abc.vercel-dns-017.com"] : []));
    const { body } = await senders({ ...form, shop: front.id, domainId: domain.id });
    const [first, ...rest] = body.sender.records as SenderRecord[];
    expect(first).toEqual({ type: "CNAME", name: "morrow.brand.example", value: "abc.vercel-dns-017.com.", website: true });
    expect(rest.some((r) => r.website)).toBe(false);
    // The catch-all's own answer is not mistaken for the record; one that only this name gives is.
    expect((await recordsFound([first]))[0]).toBe(false);
    dns.resolveCname.mockImplementation(async (name) => (name === "morrow.brand.example" ? ["abc.vercel-dns-017.com"] : []));
    expect((await recordsFound([first]))[0]).toBe(true);
  });
  it("asks for no website record on a registered domain, or without a catch-all", async () => {
    const sites = (hostname: string) => [{ hostname, verification: [] }];
    dns.resolve4.mockImplementation(async (name) => { throw Object.assign(new Error(name), { code: "ENOTFOUND" }); });
    expect(await websiteRecords("mail.shop.brand.example", sites("shop.brand.example"))).toEqual([]);
    dns.resolve4.mockImplementation(async () => ["192.0.2.1"]);
    dns.resolveSoa.mockImplementation(async (name) => { if (name === "brand.example") return {}; throw new Error(name); });
    expect(await websiteRecords("mail.brand.example", sites("www.brand.example"))).toEqual([]);
    expect(await websiteRecords("mail.shop.brand.example", sites("www.shop.brand.example"))).toMatchObject([{ name: "www.shop.brand.example", website: true }]);
    // A shop on the mail. name itself.
    expect(await websiteRecords("mail.brand.example", sites("mail.brand.example"))).toMatchObject([{ name: "mail.brand.example" }]);
  });
  it("keeps sending from the old domain until the new one is verified, then changes over", async () => {
    const { front, domain, from } = await running();
    Object.assign(domain, { role: "previous" });
    const next = { ...domain, id: randomUUID(), hostname: "new.example", role: "primary" };
    state.store_domains.push(next as never);
    unverified.add("mail.new.example");
    const saved = await senders({ ...form, fromLocal: "hello", shop: front.id, domainId: next.id });
    expect(saved.body.sender).toMatchObject({ status: "verified", address: "hello@mail.morrow.example", moving: { domain: "mail.new.example", domain_id: next.id } });
    expect(saved.body.sender.moving.records.length).toBeGreaterThan(2);
    expect(saved.body.found).toHaveLength(saved.body.sender.moving.records.length);
    expect(calls.some((c) => c.startsWith("DELETE"))).toBe(false);
    // The stand-in keeps one state for every domain; only the new one is waiting.
    identity = { verified: true };
    const ann = person("ann@example.com", front);
    await enrolSignup(STORE_ID, front.id, ann.id);
    await runEmailAutomations(5000);
    expect(outbox[0].FromEmailAddress).toContain("hello@mail.morrow.example");

    unverified.clear();
    expect((await senders({ action: "check", shop: front.id })).body.sender).toMatchObject({ status: "verified", address: "hello@mail.new.example", domain_id: next.id, moving: null });
    expect(state.email_senders.find((row) => row.id === from.id)?.domain).toBe("mail.new.example");
  });
  it("must be on a domain connected to that same shop", async () => {
    const one = shop(), two = shop("Other", "other.example");
    expect((await senders({ ...form, shop: one.front.id, domainId: two.domain.id })).status).toBe(409);
    (one.domain as { status: string }).status = "pending";
    expect((await senders({ ...form, shop: one.front.id, domainId: one.domain.id })).status).toBe(409);
    expect(state.email_senders).toHaveLength(0);
  });
  it("pauses when its domain is disconnected or its records go, and comes back when they do", async () => {
    const { front, domain } = shop(), from = sender(front, domain);
    identity = { verified: false };
    expect(await checkSender(from)).toMatchObject({ status: "paused", pause_reason: "verification_failed" });
    identity = { verified: true };
    const back = await checkSender(state.email_senders[0] as EmailSender);
    expect(back.status).toBe("verified");
    expect(await checkSender({ ...back, domain_id: null })).toMatchObject({ status: "paused", pause_reason: "domain_removed" });
  });
});

describe("bounces and spam reports", () => {
  const sns = (event: unknown, overrides: Record<string, string> = {}) => {
    const message: Record<string, string> = { Type: "Notification", MessageId: "1", TopicArn: TOPIC, Message: JSON.stringify(event), Timestamp: "2026-12-25T00:00:00Z", SignatureVersion: "2",
      SigningCertURL: "https://sns.eu-north-1.amazonaws.com/SimpleNotificationService-abc.pem", ...overrides };
    const text = ["Message", "MessageId", "Timestamp", "TopicArn", "Type"].map((key) => `${key}\n${message[key]}\n`).join("");
    message.Signature ??= createSign("RSA-SHA256").update(text).sign(keys.privateKey, "base64");
    return webhook(new Request(`${ORIGIN}/api/webhooks/ses`, { method: "POST", body: JSON.stringify(message) }));
  };
  it("stop every marketing email to that address, and forged ones are refused", async () => {
    const { front } = await running(), ana = person("ana@example.com", front);
    await enrolSignup(STORE_ID, front.id, ana.id); await runEmailAutomations();
    const event = { eventType: "Complaint", mail: { tags: { send_id: [outbox[0].EmailTags![0].Value] } } };
    expect((await sns(event, { Signature: "AAAA" })).status).toBe(403);
    expect((await sns(event, { TopicArn: TOPIC.replace("123", "999") })).status).toBe(403);
    expect((await sns(event, { SigningCertURL: "https://evil.example/SimpleNotificationService-abc.pem" })).status).toBe(403);
    expect(state.email_suppressions).toHaveLength(0);
    expect((await sns(event)).status).toBe(200);
    expect(state.email_suppressions).toMatchObject([{ email: "ana@example.com", reason: "complained" }]);
    expect(state.email_enrolments[0].status).toBe("stopped");
    expect(state.subscribers[0]).toMatchObject({ marketing_consent: false });
  });
  it("are accepted with a quoted setting, and a missing one is named without its value", async () => {
    vi.stubEnv("SES_EVENTS_TOPIC_ARN", ` "${TOPIC}" `);
    expect((await sns({})).status).toBe(200);
    vi.stubEnv("SES_EVENTS_TOPIC_ARN", "AKIASECRET");
    expect((await sns({})).status).toBe(403);
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).toContain("SES_EVENTS_TOPIC_ARN is not an SNS topic address");
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("AKIASECRET");
  });
  it("ignore temporary bounces", async () => {
    const { front } = await running(), ana = person("ana@example.com", front);
    await enrolSignup(STORE_ID, front.id, ana.id); await runEmailAutomations();
    await sns({ eventType: "Bounce", bounce: { bounceType: "Transient" }, mail: { tags: { send_id: [outbox[0].EmailTags![0].Value] } } });
    expect(state.email_suppressions).toHaveLength(0);
  });
  it("pause a shop with too many, which only the platform owner can lift", async () => {
    const { front, from } = await running(), ana = person("ana@example.com", front);
    for (let i = 0; i < 4; i++) state.email_sends.push({ id: randomUUID(), sender_id: from.id, status: "bounced", created_at: new Date().toISOString() });
    await enrolSignup(STORE_ID, front.id, ana.id); await runEmailAutomations();
    await sns({ eventType: "Bounce", bounce: { bounceType: "Permanent", bounceSubType: "General" }, mail: { tags: { send_id: [outbox[0].EmailTags![0].Value] } } });
    expect(state.email_senders[0]).toMatchObject({ status: "paused", pause_reason: "reputation" });
    expect((await senders({ action: "check", shop: front.id })).body.sender.status).toBe("paused");
    expect((await senders({ action: "resume", id: from.id })).status).toBe(200);
    expect(state.email_senders[0]).toMatchObject({ status: "verified" });
    expect(reputationBad({ sent: 1000, bounced: 4, complained: 1 })).toBe(false);
  });
});

describe("campaigns once shops send from their own domains", () => {
  const draft = { action: "save", subject: "News", body: "Hello" };
  it("go out per shop, leave out shops without a sender, and never use the shared address", async () => {
    const one = shop(), two = shop("Other", "other.example");
    person("ana@example.com", one.front); person("bo@example.com", two.front);
    const { campaign } = (await campaigns(draft)).body;
    expect((await campaigns({ action: "send", id: campaign.id })).body.error).toMatch(/own domain/);
    expect((await campaigns({ action: "test", id: campaign.id })).status).toBe(409);
    sender(one.front, one.domain);
    expect((await campaigns({ action: "send", id: campaign.id })).body).toMatchObject({ sentNow: 1, remaining: 0 });
    expect(outbox.map((m) => m.Destination.ToAddresses[0])).toEqual(["ana@example.com"]);
    expect(outbox[0].Content.Simple.Body.Text.Data).toContain("1 High Street, London");
    expect(sendBatch).not.toHaveBeenCalled(); expect(sendEmail).not.toHaveBeenCalled();
  });
  it("stop at the daily limit and carry on later without repeats", async () => {
    const { front, domain } = shop(), from = sender(front, domain, { verified_at: new Date().toISOString() });
    for (let i = 0; i < 99; i++) state.email_sends.push({ id: randomUUID(), sender_id: from.id, created_at: new Date().toISOString(), status: "sent" });
    person("ana@example.com", front); person("bo@example.com", front);
    const { campaign } = (await campaigns(draft)).body;
    expect((await campaigns({ action: "send", id: campaign.id })).body).toMatchObject({ sentNow: 1, remaining: 1, held: expect.stringMatching(/limit for today/) });
    later(25 * 3_600_000);
    expect((await campaigns({ action: "send", id: campaign.id })).body).toMatchObject({ sentNow: 1, total: 2, remaining: 0 });
    expect(new Set(outbox.map((m) => m.Destination.ToAddresses[0])).size).toBe(2);
  });
  it("keep going out as before until then", async () => {
    vi.stubEnv("SES_ACCESS_KEY_ID", "");
    const { front } = shop(); person("ana@example.com", front); person("gone@example.com", front);
    state.email_suppressions.push({ store_id: STORE_ID, email: "gone@example.com", reason: "bounced" });
    sendBatch.mockResolvedValue({ data: {}, error: null });
    const { campaign } = (await campaigns(draft)).body;
    expect((await campaigns({ action: "send", id: campaign.id })).body).toMatchObject({ sentNow: 1 });
    expect(sendBatch).toHaveBeenCalledOnce();
  });
});

it("reads delays and limits the way they are shown", () => {
  expect([splitDelay(0), splitDelay(90), splitDelay(120), splitDelay(2880)]).toEqual([{ value: 0, unit: "minutes" }, { value: 90, unit: "minutes" }, { value: 2, unit: "hours" }, { value: 2, unit: "days" }]);
  expect(joinDelay(500, "days")).toBe(90 * 1440);
  expect(describeDelay(1440, false)).toBe("1 day after the previous email");
  expect(dailyLimit(null)).toBe(100);
  expect(dailyLimit(new Date(Date.now() - 20 * 86_400_000).toISOString())).toBe(5000);
  const steps = [{ id: "a", position: 0 }, { id: "b", position: 1 }, { id: "c", position: 2 }] as AutomationStep[];
  expect(nextStep(steps, new Set(["b"]))?.id).toBe("c");
  expect(nextStep(steps, new Set(["gone"]))?.id).toBe("a");
});

it("says where each shop stands on the Email senders page", () => {
  expect(senderStage(null, false)).toBe("domain");
  expect(senderStage(null, true)).toBe("setup");
  expect(senderStage({ status: "pending" }, true)).toBe("verify");
  expect(senderStage({ status: "paused" }, false)).toBe("paused");
  expect(senderStage({ status: "verified" }, true)).toBe("ready");
});
