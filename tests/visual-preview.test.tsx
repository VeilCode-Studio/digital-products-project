// Static browser-review fixtures using real page components and mocked services.
// These files are written under .preview and never served by the production app.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { resetFakes, seedOrder, seedProduct, seedPhysicalStore, seedPhysicalOrder, state, storageExists } from "./fakes";
import { startPhysicalCheckout } from "../lib/physical-checkout";
import PhysicalThankYou from "../app/s/[slug]/thank-you/page";

vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "delivery.example.com", "x-vercel-ip-country": "US" }), cookies: async () => ({ get: () => ({ value: "fixture-token" }) }) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push() {}, replace() {}, refresh() {} }),
  usePathname: () => "/admin",
  redirect: (url: string) => { throw new Error(`Redirect: ${url}`); },
  notFound: () => { throw new Error("Not found"); },
}));

import Home from "../app/(home)/page";
import Dashboard from "../app/admin/(workspace)/(overview)/page";
import ProductPage from "../app/p/[slug]/page";
import EditProduct from "../app/admin/(workspace)/products/[id]/page";
import { AdminShell } from "../components/admin-shell";
import { PaymentSettings } from "../components/payment-settings";
import { DomainsView } from "../components/domains-view";
import ProductsPage from "../app/admin/(workspace)/products/page";
import StoresPage from "../app/admin/(workspace)/stores/page";
import { CatalogList } from "../components/catalog-list";
import { AssistantCluster } from "../components/connections/assistant-cluster";
import { ConnectionsView } from "../components/connections/connections-view";
import { SettingsForm } from "../components/settings-form";
import NewStorePage from "../app/admin/(workspace)/products/new-store/page";
import { clearFeatureCache } from "../lib/platform-features";

it("hides storefront creation prompts while paused and restores their design when enabled", async () => {
  resetFakes();
  for (const row of state.platform_features) if (row.key === "storefronts") row.enabled = false;
  clearFeatureCache();
  const renderPage = async () => renderToStaticMarkup(await NewStorePage({ searchParams: Promise.resolve({}) }));
  const paused = await renderPage();
  expect(paused).not.toContain('href="/admin/site"');
  expect(paused).not.toContain("Create your storefront");
  expect(paused).toContain("Design my own look");
  expect(paused).toContain("Create store");
  for (const row of state.platform_features) if (row.key === "storefronts") row.enabled = true;
  clearFeatureCache();
  const enabled = await renderPage();
  expect(enabled).toContain('class="storefront-create-link" href="/admin/site"');
  expect(enabled).toContain("Create your storefront");
  expect(enabled).toContain("Bring your products together with your own homepage");
});

it("shows only standalone physical products as single-product store cards", async () => {
  resetFakes();
  const empty = renderToStaticMarkup(await StoresPage());
  expect(empty).toContain("Your first single-product store starts here.");
  const digital = seedProduct();
  const { product } = seedPhysicalStore();
  const row = state.products.find((p) => p.id === product.id)!;
  const card = renderToStaticMarkup(await StoresPage());
  expect(card).toContain(`href="/admin/products/${product.id}"`);
  expect(card).toContain("?preview=1");
  expect(card).toContain(`Duplicate ${product.name}`);
  expect(card).not.toContain(digital.id);
  expect(card.includes("Visit live store")).toBe(row.status === "published");
  row.brand = { accent: "not a colour" };
  expect(renderToStaticMarkup(await StoresPage())).toContain("storefront-manager-card");
  row.storefront_id = "5e1f0c1a-0000-4000-8000-000000000001";
  expect(renderToStaticMarkup(await StoresPage())).not.toContain("storefront-manager-card");
});

it("keeps catalog actions and private-file boundaries while displaying uploaded artwork", () => {
  resetFakes();
  const digital = seedProduct({ cover_path: "cover.png", storage_path: "private-download.pdf" });
  const digitalMarkup = renderToStaticMarkup(<CatalogList products={[digital]} />);
  expect(digitalMarkup).toContain(`/api/products/${digital.id}/cover/${digital.revision}`);
  expect(digitalMarkup).toContain(`/admin/products/${digital.id}`);
  expect(digitalMarkup).toContain("Edit");
  expect(digitalMarkup).not.toContain("private-download.pdf");
  const { product } = seedPhysicalStore();
  const valid = renderToStaticMarkup(<CatalogList products={[product]} />);
  expect(valid).toContain(`${product.store_id}/${product.id}/media/a.webp`);
  expect(valid).toContain("Duplicate");
  const foreign = structuredClone(product);
  foreign.page = { version: 1, sections: [{ id: "hero", type: "hero", data: { headline: "Foreign media", media: [{ path: "another-store/another-product/media/private.webp", kind: "image", alt: "" }] } }] };
  const fallback = renderToStaticMarkup(<CatalogList products={[foreign]} />);
  expect(fallback).not.toContain("another-store");
  expect(fallback).toContain("Product store");
  expect(fallback).toContain(`/admin/products/${product.id}`);
});

/** Live store pages count visits in an async component, which renderToStaticMarkup can't wait for. */
async function renderPage(view: React.ReactNode) {
  const stream = await renderToReadableStream(view);
  await stream.allReady;
  return (await new Response(stream).text()).replaceAll("<!-- -->", "");
}

it("shows payment confirmation only after the physical order has been recorded", async () => {
  resetFakes(); seedPhysicalStore();
  const checkoutId = crypto.randomUUID();
  await startPhysicalCheckout({ productId: "glow-lamp", variantId: "0b5e3c3e-6f4a-4f63-9a3c-1f0d3a1e2b01", quantity: 1, checkoutId });
  const props = { params: Promise.resolve({ slug: "glow" }), searchParams: Promise.resolve({ ref: checkoutId }) };
  const pending = await renderPage(await PhysicalThankYou(props));
  expect(pending).toContain("Checking your payment");
  expect(pending).not.toContain("Confirmation on its way");
  expect(pending).not.toContain("We&#x27;ve emailed your receipt");
  seedPhysicalOrder({ stripe_session_id: state.checkouts[0].stripe_session_id! });
  const order = state.orders[0];
  order.physical_snapshot = { ...order.physical_snapshot!, processingDays: { min: 1, max: 3 }, shipping: { name: "Canada", amount: 670, minDays: 6, maxDays: 9 } };
  const confirmed = await renderPage(await PhysicalThankYou(props));
  expect(confirmed).toContain("Thank you. Your order is confirmed.");
  // This buyer's own option plus processing, not the store's US rates.
  expect(confirmed).toContain("usually arrive 7–12 business days after ordering");
  order.physical_snapshot = { ...order.physical_snapshot!, shipping: { name: "Canada", amount: 670, minDays: 0, maxDays: 0 } };
  const unknown = await renderPage(await PhysicalThankYou(props));
  expect(unknown).toContain("tracking link as soon as it ships");
  expect(unknown).not.toContain("business day");
});

it("loads related-product covers from the platform when the product page is on a custom domain", async () => {
  resetFakes();
  const suggestion = seedProduct({ slug: "suggestion", cover_path: "public-cover.png", cover_type: "image/png" });
  const product = seedProduct({ slug: "main", related_ids: [suggestion.id] });
  const stream = await renderToReadableStream(await ProductPage({ params: Promise.resolve({ slug: product.slug }), searchParams: Promise.resolve({}) }));
  const markup = await new Response(stream).text();
  expect(markup).toContain(`src="https://delivery.example.com/api/products/${suggestion.id}/cover/${suggestion.revision}"`);
});

it("keeps older orders visible and counts a full sales window beyond 100 orders", async () => {
  resetFakes();
  seedProduct();
  const created_at = new Date(Date.now() - 40 * 86400000).toISOString();
  for (let i = 0; i < 105; i++) seedOrder({created_at, amount_total: 250, email_status: "sent"});
  const render = async (days: string) => renderToStaticMarkup(await Dashboard({searchParams: Promise.resolve({days})}));
  const short = await render("14");
  expect(short).toContain("No orders from");
  expect(short).toContain("Latest 5 orders");
  expect(short).toContain("$12.50");
  const long = await render("90");
  expect(long).toContain("$262.50");
  expect(long).toContain("$2.50");
});

it("renders real store and owner pages with an isolated catalog for browser review", async () => {
  resetFakes();
  const product = seedProduct({ id: "lead-to-kickoff", slug: "lead-to-kickoff", name: "Lead to Kickoff: The Client Onboarding System", tagline: "Turn a new inquiry into a confident project kickoff.", description: "A practical guide and editable templates for the work between a new lead and a great kickoff.\n\nBuild a clear, repeatable process that makes every new client feel in good hands." });
  const { product: physical } = seedPhysicalStore({ name: "Mira Shell Crossbody Bag", status: "published" });
  seedPhysicalOrder({product_id:physical.id});
  const views = {
    "settings.html": <AdminShell active="/admin/settings"><div className="settings-page"><div className="admin-page-heading settings-heading"><div><span className="eyebrow">MAKE YOURSELF AT HOME</span><h1>Store settings</h1><p>A few details that make this space yours.</p></div></div><SettingsForm store={state.stores[0]} /><PaymentSettings enabled configured livemode={false} connection={{ accountId: "acct_exampleStore", status: "connected", country: "GB", requirementsCount: 0 }} /></div></AdminShell>,
    "connections.html": <AdminShell active="/admin/connections"><div className="admin-page-heading conn-heading"><div className="conn-heading-copy"><span className="eyebrow">YOUR ASSISTANTS</span><h1>Connections</h1><p>Let Claude, ChatGPT, Gemini and their command-line tools read the store, research products and build drafts.</p></div><AssistantCluster /></div><ConnectionsView endpoint="https://delivery.example.com/api/mcp" initialConnections={[]} activity={[]} /></AdminShell>,
    "domains.html": <AdminShell active="/admin/domains"><DomainsView now={0} domains={[]} products={[{ id: physical.id, name: physical.name, kind: "physical", status: "published" }]} ready purchasePreview purchaseMode="live" /></AdminShell>,
    "store-editor.html": <AdminShell active="/admin/stores">{await EditProduct({ params: Promise.resolve({ id: physical.id }), searchParams: Promise.resolve({}) })}</AdminShell>,
    "index.html": await Home({ searchParams: Promise.resolve({ "landing-theme": "classic" }) }),
    "dashboard.html": <AdminShell>{await Dashboard({ searchParams: Promise.resolve({}) })}</AdminShell>,
    "products.html": <AdminShell active="/admin/products">{await ProductsPage({ searchParams: Promise.resolve({}) })}</AdminShell>,
    "stores.html": <AdminShell active="/admin/stores">{await StoresPage()}</AdminShell>,
    "product.html": await ProductPage({ params: Promise.resolve({ slug: product.slug }), searchParams: Promise.resolve({}) }),
    "editor.html": await EditProduct({ params: Promise.resolve({ id: product.id }), searchParams: Promise.resolve({}) }),
    "payments.html": <AdminShell active="/admin/settings"><div className="admin-page-heading"><div><span className="eyebrow">MAKE YOURSELF AT HOME</span><h1>Store settings</h1><p>Manage where your sales land.</p></div></div><PaymentSettings enabled configured livemode={false} connection={{ accountId: "acct_exampleStore", status: "connected", country: "GB", requirementsCount: 0 }} /></AdminShell>,
    "payments-setup.html": <AdminShell active="/admin/settings"><div className="admin-page-heading"><h1>Store settings</h1></div><PaymentSettings enabled={false} configured={false} livemode={false} connection={null} /></AdminShell>,
  };
  const css = await readFile(join(process.cwd(), "app/globals.css"), "utf8");
  const domainCss = (await Promise.all(["admin-theme.css", "admin/(workspace)/email-tools.css", "admin/domains.css"].map((name) => readFile(join(process.cwd(), "app", name), "utf8")))).join("\n");
  const editorCss = (await Promise.all(["admin-theme.css", "admin/store-editor.css"].map((name) => readFile(join(process.cwd(), "app", name), "utf8")))).join("\n");
  const connectionCss = (await Promise.all(["admin-theme.css", "admin/connections.css"].map((name) => readFile(join(process.cwd(), "app", name), "utf8")))).join("\n");
  const settingsCss = (await Promise.all(["admin-theme.css", "admin/settings.css"].map((name) => readFile(join(process.cwd(), "app", name), "utf8")))).join("\n");
  const output = join(process.cwd(), ".preview");
  await mkdir(output, { recursive: true });
  for (const [filename, view] of Object.entries(views)) {
    const markup = await renderPage(view);
    expect(markup).not.toContain("owner-token");
    await writeFile(join(output, filename), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Local visual fixture</title><style>${css}${filename === "settings.html" ? settingsCss : filename === "connections.html" ? connectionCss : filename === "domains.html" ? domainCss : filename === "store-editor.html" ? editorCss : ["dashboard.html", "products.html", "stores.html", "payments.html", "payments-setup.html"].includes(filename) ? (await Promise.all(["admin-theme.css","admin/products.css","admin/workspace-summary.css","admin/overview.css"].map(file=>readFile(join(process.cwd(),"app",file),"utf8")))).join("\n") : ""}</style></head><body>${markup}</body></html>`, "utf8");
  }
}, 20_000); // Renders many full pages, so it needs longer than the default under a parallel run.

it("does not label a seeded filename as attached when the stored PDF is missing", async () => {
  resetFakes();
  const product = seedProduct();
  storageExists.mockResolvedValueOnce({ data: false, error: { status: 400, message: "Object not found" } });
  const view = await EditProduct({ params: Promise.resolve({ id: product.id }), searchParams: Promise.resolve({}) });
  const markup = renderToStaticMarkup(view);
  expect(markup).toContain("The saved download could not be found.");
  expect(markup).not.toContain("Your download is saved and ready for delivery.");
});

it("shows an uncertain file status during a Storage outage rather than claiming attachment or absence", async () => {
  resetFakes();
  const product = seedProduct();
  storageExists.mockRejectedValueOnce(new Error("Storage unavailable"));
  const view = await EditProduct({ params: Promise.resolve({ id: product.id }), searchParams: Promise.resolve({}) });
  const markup = renderToStaticMarkup(view);
  expect(markup).toContain("check the saved download. Reload the page or choose a replacement.");
  expect(markup).not.toContain("Your download is saved and ready for delivery.");
  expect(markup).not.toContain("The saved download could not be found.");
});
