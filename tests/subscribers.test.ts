import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedProduct, seedStorefront, sendEmail, signUrl, state } from "./fakes";
import { renderToStaticMarkup } from "react-dom/server";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: vi.fn(), delete: vi.fn() }) }));

import { POST as subscribeRoute } from "../app/api/subscribe/route";
import { GET as freeDownload } from "../app/api/free-download/route";
import { POST as unsubscribeRoute } from "../app/api/unsubscribe/route";
import { POST as adminRoute } from "../app/api/admin/subscribers/route";
import { GET as exportRoute } from "../app/api/admin/subscribers/export/route";
import { POST as newsletterRoute } from "../app/api/newsletter/route";
import { POST as confirmRoute } from "../app/api/newsletter/confirm/route";
import { CONSENT_TEXT, currentGift, NEWSLETTER_CONSENT } from "../lib/subscribers";
import { starterSite } from "../lib/store-site";
import { emailButton } from "../lib/email-button";
import { siteDomainPath } from "../lib/site-domain-rules";
import ConfirmPage from "../app/newsletter/confirm/page";
import UnsubscribePage from "../app/unsubscribe/page";
import DownloadError, { generateMetadata as downloadErrorDetails } from "../app/download-error/page";

const ORIGIN = "https://delivery.example.com";
const post = (body: unknown) => subscribeRoute(new Request(`${ORIGIN}/api/subscribe`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }));
const admin = (body: unknown) => adminRoute(new Request(`${ORIGIN}/api/admin/subscribers`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }));
const linkIn = (call: number, path: string) => {
  const message = sendEmail.mock.calls[call][0] as { text: string };
  return new URL(message.text.match(new RegExp(`${ORIGIN}${path}\\?token=[A-Za-z0-9_-]+`))![0]);
};

function offerGift() {
  const gift = seedProduct({ slug: "checklist", name: "Launch Checklist: 30 steps", status: "draft", price_amount: null, stripe_price_id: null, storage_path: "store/checklist.pdf", download_filename: "Checklist.pdf" });
  (state.stores[0] as Record<string, unknown>).gift_product_id = gift.id;
  return gift;
}

beforeEach(() => { resetFakes(); jar.clear(); vi.spyOn(console, "error").mockImplementation(() => {}); vi.spyOn(console, "warn").mockImplementation(() => {}); });

describe("the free download and email list", () => {
  it("only offers a download once the owner picks a product with a file", async () => {
    expect(await currentGift()).toBeNull();
    jar.set("veilcode_owner", "owner-token");
    const noFile = seedProduct({ storage_path: null });
    expect((await admin({ action: "gift", productId: noFile.id })).status).toBe(400);
    const gift = seedProduct({ storage_path: "store/guide.pdf", name: "Pricing Guide: the basics" });
    expect((await admin({ action: "gift", productId: gift.id })).status).toBe(200);
    expect(await currentGift()).toMatchObject({ id: gift.id, shortName: "Pricing Guide" });
    expect((await post({ email: "x@example.com" })).status).toBe(200);
    expect((await admin({ action: "gift", productId: null })).status).toBe(200);
    expect(await currentGift()).toBeNull();
  });

  it("emails a working download link, and records marketing consent only when ticked", async () => {
    const gift = offerGift();
    expect((await post({ email: " Reader@Example.com ", marketing: false })).status).toBe(200);
    expect(state.subscribers[0]).toMatchObject({ email: "reader@example.com", marketing_consent: false, consent_text: null, gift_product_id: gift.id });
    const first = sendEmail.mock.calls[0][0] as { to: string; subject: string; headers?: unknown; text: string };
    expect(first).toMatchObject({ to: "reader@example.com", subject: "Your free download: Launch Checklist" });
    expect(first.headers).toBeUndefined();
    expect(first.text).not.toContain("Unsubscribe");

    signUrl.mockResolvedValue({ data: { signedUrl: "https://files.example/checklist.pdf" }, error: null });
    const download = await freeDownload(new Request(linkIn(0, "/api/free-download")));
    expect(download.headers.get("location")).toBe("https://files.example/checklist.pdf");
    expect(state.subscribers[0].download_count).toBe(1);

    const fan = await post({ email: "fan@example.com", marketing: true });
    expect(fan.status).toBe(200);
    expect(state.subscribers[1]).toMatchObject({ marketing_consent: true, consent_text: CONSENT_TEXT });
    expect(state.subscribers[1].consented_at).toBeTruthy();
    const second = sendEmail.mock.calls[1][0] as { headers: Record<string, string>; text: string };
    expect(second.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(second.text).toContain(`${ORIGIN}/unsubscribe?token=`);
  });

  it("won't flood an inbox, ignores bots and rejects bad addresses", async () => {
    offerGift();
    await post({ email: "a@example.com" });
    await post({ email: "a@example.com" });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect((await post({ email: "bot@example.com", website: "http://spam" })).status).toBe(200);
    expect(state.subscribers.some((entry) => entry.email === "bot@example.com")).toBe(false);
    expect((await post({ email: "not-an-email" })).status).toBe(400);
  });

  it("unsubscribes with one click from a mail app, but never from merely opening the link", async () => {
    offerGift();
    await post({ email: "fan@example.com", marketing: true });
    const token = state.subscribers[0].unsubscribe_token as string;
    const response = await unsubscribeRoute(new Request(`${ORIGIN}/api/unsubscribe?token=${token}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" }));
    expect(response.status).toBe(200);
    expect(state.subscribers[0]).toMatchObject({ marketing_consent: false });
    expect(state.subscribers[0].unsubscribed_at).toBeTruthy();

    // Ticking the box again later re-subscribes them, with fresh consent.
    state.subscribers[0].last_sent_at = null;
    await post({ email: "fan@example.com", marketing: true });
    expect(state.subscribers[0]).toMatchObject({ marketing_consent: true, unsubscribed_at: null });

    const page = await unsubscribeRoute(new Request(`${ORIGIN}/api/unsubscribe?token=${token}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "from=page" }));
    expect(page.status).toBe(303);
    expect(page.headers.get("location")).toBe(`${ORIGIN}/unsubscribe?done=1`);
  });

  it("shows shoppers exactly the consent wording that gets recorded", () => {
    expect(readFileSync("components/site/gift-signup.tsx", "utf8")).toContain(`const CONSENT = "${CONSENT_TEXT}";`);
  });

  it("exports the list with consent for the owner only", async () => {
    offerGift();
    await post({ email: "fan@example.com", marketing: true });
    expect((await exportRoute()).status).toBe(401);
    jar.set("veilcode_owner", "owner-token");
    const csv = await (await exportRoute()).text();
    expect(csv).toContain('"fan@example.com","yes"');
    expect(csv).toContain(CONSENT_TEXT);
  });
});

describe("the newsletter block (double opt-in)", () => {
  const signup = (body: unknown) => newsletterRoute(new Request(`${ORIGIN}/api/newsletter`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }));
  const confirm = (token: string) => confirmRoute(new Request(`${ORIGIN}/api/newsletter/confirm?token=${token}`, { method: "POST" }));
  const storeId = () => state.stores[0].id as string;

  it("only joins the list once the emailed link is confirmed with a button press", async () => {
    expect((await signup({ email: "New@Example.com", storeId: storeId() })).status).toBe(200);
    expect(state.subscribers[0]).toMatchObject({ email: "new@example.com", source: "newsletter", marketing_consent: false, consent_text: null });
    const link = linkIn(0, "/newsletter/confirm");
    expect(sendEmail.mock.calls[0][0]).toMatchObject({ to: "new@example.com" });
    const token = link.searchParams.get("token")!;
    expect(state.subscribers[0].confirm_token_hash).not.toBe(token);

    const done = await confirm(token);
    expect(done.status).toBe(303);
    expect(done.headers.get("location")).toBe(`${ORIGIN}/newsletter/confirm?done=1&shop=${storeId()}`);
    expect(state.subscribers[0]).toMatchObject({ marketing_consent: true, consent_text: NEWSLETTER_CONSENT, confirm_token_hash: null });

    // The link is single-use, and a confirmed address gets no more emails from the form.
    expect((await confirm(token)).headers.get("location")).toContain("invalid=1");
    await signup({ email: "new@example.com", storeId: storeId() });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("rejects expired links, bad emails, other stores and bots", async () => {
    await signup({ email: "late@example.com", storeId: storeId() });
    const token = linkIn(0, "/newsletter/confirm").searchParams.get("token")!;
    state.subscribers[0].confirm_expires_at = new Date(Date.now() - 1000).toISOString();
    expect((await confirm(token)).headers.get("location")).toContain("invalid=1");
    expect(state.subscribers[0].marketing_consent).toBe(false);

    expect((await signup({ email: "nope", storeId: storeId() })).status).toBe(400);
    expect((await signup({ email: "a@example.com", storeId: "not-a-store" })).status).toBe(400);
    expect((await signup({ email: "bot@example.com", website: "spam", storeId: storeId() })).status).toBe(200);
    expect(state.subscribers.some((s) => s.email === "bot@example.com")).toBe(false);
  });

  it("keeps a free-download subscriber's history and adds consent only on confirming", async () => {
    offerGift();
    await post({ email: "fan@example.com", marketing: false });
    state.subscribers[0].last_sent_at = null;
    await signup({ email: "fan@example.com", storeId: storeId() });
    expect(state.subscribers).toHaveLength(1);
    expect(state.subscribers[0]).toMatchObject({ source: "free-download", marketing_consent: false });
    await confirm(linkIn(1, "/newsletter/confirm").searchParams.get("token")!);
    expect(state.subscribers[0]).toMatchObject({ source: "free-download", marketing_consent: true });
  });
});

describe("each shop's own brand on subscription emails and pages", () => {
  const signup = (body: unknown) => newsletterRoute(new Request(`${ORIGIN}/api/newsletter`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }));
  const storeId = () => state.stores[0].id as string;
  const shops = () => {
    (state.stores[0] as Record<string, unknown>).name = "Spire Holdings";
    return { morrow: seedStorefront(starterSite("Morrow & Thread", "catalog"), storeId()), form: seedStorefront(starterSite("Form Studio", "catalog"), storeId()) };
  };
  const sent = (call: number) => sendEmail.mock.calls[call][0] as { from: string; subject: string; html: string; text: string };
  const page = async (Page: typeof ConfirmPage, params: Record<string, string>) => renderToStaticMarkup(await Page({ searchParams: Promise.resolve(params) }));
  const never = (value: string) => { expect(value).not.toContain("Spire Holdings"); expect(value).not.toContain("PodStore"); expect(value).not.toContain("Dashboard"); };

  it("carries the storefront from the email to the page that follows, never the workspace or PodStore", async () => {
    const { morrow } = shops();
    await signup({ email: "a@example.com", storeId: storeId(), storefrontId: morrow.id });
    const email = sent(0);
    expect(email.from).toMatch(/^Morrow & Thread </);
    expect(email.subject).toContain("Morrow & Thread");
    expect(email.html).toContain("Morrow &amp; Thread");
    expect(email.html).toContain(`/api/site-icon/site/${morrow.id}/`);
    expect(email.text).toContain(`/sites/${morrow.id}`);
    never(email.html); never(email.text);

    const link = linkIn(0, "/newsletter/confirm");
    const token = link.searchParams.get("token")!;
    const ask = await page(ConfirmPage, { token });
    expect(ask).toContain("Get emails from Morrow &amp; Thread?");
    expect(ask).toContain("a@example.com");
    never(ask);

    const done = await confirmRoute(new Request(`${ORIGIN}/api/newsletter/confirm?token=${token}`, { method: "POST" }));
    const params = Object.fromEntries(new URL(done.headers.get("location")!).searchParams);
    expect(params).toEqual({ done: "1", shop: morrow.id });
    const after = await page(ConfirmPage, params);
    expect(after).toContain("on the list");
    expect(after).toContain(`/sites/${morrow.id}`);
    never(after);

    const leave = await page(UnsubscribePage, { token: state.subscribers[0].unsubscribe_token as string });
    expect(leave).toContain("Morrow &amp; Thread");
    never(leave);
  });

  it("follows the shop they signed up on last until they confirm, and never another workspace's", async () => {
    const { morrow, form } = shops();
    await signup({ email: "a@example.com", storeId: storeId(), storefrontId: morrow.id });
    state.subscribers[0].last_sent_at = null;
    await signup({ email: "a@example.com", storeId: storeId(), storefrontId: form.id });
    expect(sent(1).from).toMatch(/^Form Studio </);
    expect(state.subscribers[0].storefront_id).toBe(form.id);

    state.subscribers[0].marketing_consent = true;
    await signup({ email: "a@example.com", storeId: storeId(), storefrontId: form.id });
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(state.subscribers[0].storefront_id).toBe(form.id);

    const other = seedStorefront(starterSite("Stranger", "catalog"), "6f0f7d1e-0000-4000-8000-000000000009");
    const leave = await page(UnsubscribePage, { token: state.subscribers[0].unsubscribe_token as string, shop: other.id });
    expect(leave).toContain("Form Studio");
    expect(leave).not.toContain("Stranger");
  });

  it("lets someone on one shop's list join another's, once they confirm it there too", async () => {
    const { morrow, form } = shops();
    const confirm = (token: string) => confirmRoute(new Request(`${ORIGIN}/api/newsletter/confirm?token=${token}`, { method: "POST" }));
    const tokenOf = (call: number) => linkIn(call, "/newsletter/confirm").searchParams.get("token")!;
    await signup({ email: "a@example.com", storeId: storeId(), storefrontId: morrow.id });
    await confirm(tokenOf(0));

    // Straight away, without waiting out the first shop's email; asking twice sends one.
    await signup({ email: "a@example.com", storeId: storeId(), storefrontId: form.id });
    await signup({ email: "a@example.com", storeId: storeId(), storefrontId: form.id });
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(sent(1).from).toMatch(/^Form Studio </);
    expect(state.subscriber_storefronts).toMatchObject([{ storefront_id: form.id, confirmed_at: null }]);
    expect(await page(ConfirmPage, { token: tokenOf(1) })).toContain("Get emails from Form Studio?");

    const done = await confirm(tokenOf(1));
    expect(new URL(done.headers.get("location")!).searchParams.get("shop")).toBe(form.id);
    expect(state.subscriber_storefronts[0]).toMatchObject({ consent_text: NEWSLETTER_CONSENT, confirm_token_hash: null });
    expect(state.subscriber_storefronts[0].confirmed_at).toBeTruthy();
    expect(state.subscribers).toHaveLength(1);
    expect(state.subscribers[0]).toMatchObject({ storefront_id: morrow.id, marketing_consent: true });
    expect((await confirm(tokenOf(1))).headers.get("location")).toContain("invalid=1");
    await signup({ email: "a@example.com", storeId: storeId(), storefrontId: form.id });
    expect(sendEmail).toHaveBeenCalledTimes(2);

    // One unsubscribe ends both, and an old shop doesn't come back later.
    await unsubscribeRoute(new Request(`${ORIGIN}/api/unsubscribe?token=${state.subscribers[0].unsubscribe_token}`, { method: "POST" }));
    expect(state.subscribers[0].marketing_consent).toBe(false);
    expect(state.subscriber_storefronts).toHaveLength(0);
  });

  it("dresses an ended download link as the shop, and never trusts an unknown one", async () => {
    const { morrow } = shops();
    const ended = await freeDownload(new Request(`${ORIGIN}/api/free-download?token=${"x".repeat(43)}&shop=${morrow.id}`));
    expect(ended.headers.get("location")).toBe(`${ORIGIN}/download-error?shop=${morrow.id}`);
    const html = renderToStaticMarkup(await DownloadError({ searchParams: Promise.resolve({ shop: morrow.id }) }));
    expect(html).toContain("Morrow &amp; Thread");
    never(html);
    const details = await downloadErrorDetails({ searchParams: Promise.resolve({ shop: morrow.id }) });
    expect(details.openGraph).toMatchObject({ siteName: "Morrow & Thread" });
    expect(details.icons).toBeTruthy();
    never(JSON.stringify(details));
    const odd = await freeDownload(new Request(`${ORIGIN}/api/free-download?token=bad&shop=//evil.example`));
    expect(odd.headers.get("location")).toBe(`${ORIGIN}/download-error`);
  });

  it("names a free download after the storefront it was asked for on", async () => {
    const { morrow } = shops();
    offerGift();
    await post({ email: "a@example.com", storefrontId: morrow.id });
    expect(sent(0).from).toMatch(/^Morrow & Thread </);
    never(sent(0).html);
  });

  it("shows a plain page, without PodStore, for a link that says nothing", async () => {
    never(await page(ConfirmPage, { token: "nope" }));
    never(await page(UnsubscribePage, { token: "nope" }));
  });

  it("opens the confirmation page on a shop's own domain, and keeps buttons readable in any colour", () => {
    for (const path of ["/newsletter/confirm", "/api/newsletter/confirm"]) expect(siteDomainPath(path, storeId())).toBe(path);
    expect(emailButton("Go", "https://a.example")).toContain('bgcolor="#111111"');
    expect(emailButton("Go", "https://a.example", { color: "#f7f3ea" })).toContain('bgcolor="#111111"');
    expect(emailButton("Go", "https://a.example", { color: "#f2b705" })).toMatch(/bgcolor="#f2b705".*color:#111111/);
    expect(emailButton("Go", "https://a.example", { color: "#1f4d3a" })).toMatch(/bgcolor="#1f4d3a".*color:#ffffff/);
  });
});
