import { beforeEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { resetFakes, seedProduct, seedStorefront, state, OWNER_ID } from "./fakes";
import {
  createPersonalToken,
  updateConnectionScopes,
  revokeConnection,
} from "../lib/mcp/oauth";
import { POST } from "../app/api/mcp/route";
import { createStore, deleteStoreProduct } from "../lib/manage-stores";
import {
  getCatalogProduct,
  listProducts,
  resolveDeliveryProduct,
} from "../lib/catalog";
import { generateSiteLook, starterSite } from "../lib/store-site";
import { themeVariables, parseBrand } from "../lib/store-themes";
import { STORE_ID } from "../lib/store-config";
import { saveStoreSite, manageStoreSite } from "../lib/store-sites";
import type { McpScope } from "../lib/database.types";
const ORIGIN = "https://delivery.example.com";
let rpcId = 0;
const rpc = async (
  token: string,
  method: string,
  params: Record<string, unknown> = {},
) => {
  const r = await POST(
    new Request(ORIGIN + "/api/mcp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
    }),
  );
  return { status: r.status, body: await r.json() };
};
const token = async (scopes: McpScope[], storeId = STORE_ID) =>
  (await createPersonalToken("Catalog QA", scopes, storeId)).token;
const call = async (
  t: string,
  name: string,
  args: Record<string, unknown> = {},
) => (await rpc(t, "tools/call", { name, arguments: args })).body.result;
beforeEach(() => resetFakes());
it("preserves requested brand colors and keeps instructions out of storefront copy", async () => {
  const t = await token(["read", "build"]);
  const result = await call(t, "create_storefront_draft", {
    name: "Boundaries With Care", mode: "catalog", brief: "Use warm ivory, deep plum and terracotta with serif headings.",
    description: "Practical resources for setting boundaries.",
  });
  expect(result.structuredContent.site).toMatchObject({
    description: "Practical resources for setting boundaries.",
    look: { background: "#faf3e5", text: "#43243f", accent: "#ae523f", font: "playfair" },
    sections: expect.arrayContaining([expect.objectContaining({ type: "hero", text: "Practical resources for setting boundaries." })]),
  });
});

it("honors separate heading and body typography instructions", () => {
  expect(generateSiteLook("Serif headings with Inter body")).toMatchObject({ font: "playfair", bodyFont: "inter" });
  expect(generateSiteLook("Headings: Cormorant Garamond. Body: Lora.")).toMatchObject({ font: "cormorant", bodyFont: "lora" });
});

it("reads a storefront's own membership unless the caller requests the workspace catalogue", async () => {
  const t = await token(["read"]);
  const branded = seedStorefront(starterSite("Brand", "catalog"));
  const second = seedStorefront(starterSite("Other brand", "catalog"), STORE_ID, false);
  const member = seedProduct({ storefront_id: branded.id });
  const unrelated = seedProduct({ storefront_id: second.id });
  const standalone = seedProduct({ storefront_id: null });
  branded.site_draft!.productIds = [member.id];
  const selected = await call(t, "get_storefront", { storefront_id: branded.id });
  expect(selected.structuredContent.products.map((product: { id: string }) => product.id)).toEqual([member.id]);
  const all = await call(t, "get_storefront", { storefront_id: branded.id, include_workspace_catalog: true });
  expect(all.structuredContent.products.map((product: { id: string }) => product.id)).toEqual(expect.arrayContaining([member.id, unrelated.id, standalone.id]));
});

it("exposes draft tools without silently granting publish/delete, and supports explicit grant/revocation", async () => {
  const t = await token(["read", "build"]);
  const names = (await rpc(t, "tools/list")).body.result.tools.map(
    (v: { name: string }) => v.name,
  );
  expect(names).toEqual(
    expect.arrayContaining([
      "get_storefront",
      "preview_storefront",
      "create_storefront_draft",
      "save_storefront_draft",
      "import_storefront_image",
    ]),
  );
  expect(names).not.toContain("publish_storefront");
  expect(names).not.toContain("delete_product_store");
  expect(
    (
      await call(t, "publish_storefront", {
        revision: 0,
        confirm_name: "PodStore",
      })
    ).isError,
  ).toBe(true);
  const c = state.mcp_connections[0];
  await updateConnectionScopes(c.id, ["read", "build", "manage"]);
  const managed = (await rpc(t, "tools/list")).body.result.tools.map(
    (v: { name: string }) => v.name,
  );
  expect(managed).toContain("delete_product_store");
  expect(managed).toContain("publish_product");
  await revokeConnection(c.id);
  expect((await rpc(t, "tools/list")).status).toBe(401);
});
it("lets an assistant compose categories/pages/custom themes, saves draft separately and refuses stale writes", async () => {
  const t = await token(["read", "build"]),
    p = seedProduct();
  const initial = await call(t, "get_storefront");
  const doc = initial.structuredContent.document;
  const site = {
    ...doc.site,
    name: "Moss studio",
    look: generateSiteLook("Pottery", 17),
    productIds: [p.id],
    featuredIds: [p.id],
    collections: [
      {
        id: "mugs",
        slug: "mugs",
        name: "Mugs",
        description: "Handmade",
        productIds: [p.id],
      },
    ],
    pages: [
      {
        id: "story",
        slug: "our-story",
        title: "Our story",
        body: "Made with care.",
      },
    ],
    navigation: [
      { label: "Mugs", target: "collection:mugs" },
      { label: "Story", target: "page:story" },
    ],
  };
  const saved = await call(t, "save_storefront_draft", {
    revision: doc.revision,
    site,
  });
  expect(saved.isError).not.toBe(true);
  expect(state.stores[0].site_draft?.collections[0].name).toBe("Mugs");
  expect(state.stores[0].site_published).toBeNull();
  const stale = await call(t, "save_storefront_draft", {
    revision: doc.revision,
    site,
  });
  expect(stale.isError).toBe(true);
  const foreign = seedProduct({ store_id: randomUUID() });
  expect(
    (
      await call(t, "save_storefront_draft", {
        revision: saved.structuredContent.revision,
        site: { ...site, featuredIds: [foreign.id] },
      })
    ).isError,
  ).toBe(true);
});
it("publishes only with explicit manage permission, confirmed name and server readiness; unpublishes without deleting products", async () => {
  const t = await token(["read", "build", "manage"]);
  const p = seedProduct();
  const site = { ...starterSite("Moss studio", "catalog"), productIds: [p.id] };
  await saveStoreSite(STORE_ID, OWNER_ID, {
    revision: 0,
    action: "save",
    site,
  });
  expect(
    (
      await call(t, "publish_storefront", {
        revision: 1,
        confirm_name: "Wrong studio",
      })
    ).isError,
  ).toBe(true);
  expect(
    (
      await call(t, "publish_storefront", {
        revision: 1,
        confirm_name: "Moss studio",
      })
    ).isError,
  ).not.toBe(true);
  expect(state.stores[0].site_published?.name).toBe("Moss studio");
  expect(
    (
      await call(t, "unpublish_storefront", {
        revision: 2,
        confirm_name: "Moss studio",
      })
    ).isError,
  ).not.toBe(true);
  expect(state.stores[0].site_published).toBeNull();
  expect(state.stores[0].site_draft).not.toBeNull();
  expect(state.products).toHaveLength(1);
});
it("serves a static MCP Apps resource with isolated private preview data and never exposes downloads or credentials", async () => {
  const t = await token(["read", "build"]);
  const p = seedProduct({ status: "draft", name: "Private product" }),
    site = { ...starterSite("Private brand", "catalog"), productIds: [p.id] };
  await saveStoreSite(STORE_ID, OWNER_ID, {
    action: "save",
    revision: 0,
    site,
  });
  const tools = (await rpc(t, "tools/list")).body.result.tools;
  const previewTool = tools.find(
    (v: { name: string }) => v.name === "preview_storefront",
  );
  const uri = previewTool._meta.ui.resourceUri;
  const html = (await rpc(t, "resources/read", { uri })).body.result
    .contents[0];
  expect(html.mimeType).toBe("text/html;profile=mcp-app");
  expect(html.text).toContain("<!doctype html>");
  expect(html.text).not.toContain(p.name);
  expect(html._meta.ui.csp.connectDomains).toEqual([]);
  const preview = await call(t, "preview_storefront", { version: "draft" });
  expect(preview._meta.storefrontPreview.products[0].name).toBe(p.name);
  expect(preview.structuredContent).not.toHaveProperty("products");
  expect(JSON.stringify(preview)).not.toMatch(
    /storage_path|file\.pdf|owner-token|service_role/,
  );
  expect(
    (await call(t, "preview_storefront", { version: "published" })).isError,
  ).toBe(true);
  const noRead = await token(["build"]);
  expect(
    (await rpc(noRead, "resources/read", { uri })).body.error,
  ).toBeDefined();
});
it("keeps storefront drafts and previews isolated to the granted workspace", async () => {
  const other = randomUUID();
  state.stores.push({
    ...state.stores[0],
    id: other,
    name: "Other studio",
    owner_user_id: randomUUID(),
  });
  seedProduct({ store_id: other, name: "Other product" });
  seedProduct({ name: "Original product" });
  const t = await token(["read", "build"], other);
  const read = await call(t, "get_storefront", { include_workspace_catalog: true });
  expect(
    read.structuredContent.products.map((p: { name: string }) => p.name),
  ).toEqual(["Other product"]);
  expect(JSON.stringify(read)).not.toContain("Original product");
});
it("persists a custom product theme from creation and applies it to public style variables", async () => {
  const look = {
    ...generateSiteLook("Jewelry", 4),
    background: "#f7f3eb",
    surface: "#efe9df",
    text: "#242220",
    muted: "#55514c",
    accent: "#365b49",
    font: "fraunces" as const,
    radius: 7,
  };
  const { id } = await createStore({
    name: "Clay mug",
    slug: "clay-mug",
    look,
  });
  const p = await getCatalogProduct(id);
  const brand = parseBrand(p!.brand, STORE_ID, id);
  expect(brand.look).toEqual(look);
  expect(themeVariables("bold-dark", brand)).toMatchObject({
    "--st-bg": "#f7f3eb",
    "--st-heading-font": "var(--font-fraunces)",
    "--st-radius": "7px",
  });
  await expect(
    createStore({
      name: "Bad theme",
      slug: "bad-theme",
      look: { ...look, text: look.background },
    }),
  ).rejects.toMatchObject({ status: 400 });
});
it("requires current revision/name and ownership for deleting a store, while purchased snapshots survive removal", async () => {
  const p = seedProduct({ kind: "physical", status: "draft" }),
    foreign = seedProduct({ kind: "physical", store_id: randomUUID() });
  await expect(
    deleteStoreProduct({ id: p.id, revision: 0, confirm_name: p.name }),
  ).rejects.toMatchObject({ status: 409 });
  await expect(
    deleteStoreProduct({
      id: p.id,
      revision: p.revision,
      confirm_name: "wrong",
    }),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    deleteStoreProduct({
      id: foreign.id,
      revision: foreign.revision,
      confirm_name: foreign.name,
    }),
  ).rejects.toMatchObject({ status: 404 });
  p.deleted_at = new Date().toISOString();
  p.status = "draft";
  expect(await getCatalogProduct(p.id)).toBeNull();
  expect((await listProducts()).map((v) => v.id)).not.toContain(p.id);
  const snapshot = {
    name: p.name,
    shortName: p.name,
    emailSubject: "Your file",
    storagePath: `${STORE_ID}/${p.id}/downloads/purchased.pdf`,
    downloadFilename: "purchased.pdf",
    templatesUrl: null,
  };
  expect(await resolveDeliveryProduct(p.id, snapshot)).toEqual(snapshot);
});
it("deleting a storefront requires owner, exact name and current revision and preserves products", async () => {
  const p = seedProduct();
  const site = { ...starterSite("Moss studio", "catalog"), productIds: [p.id] };
  await saveStoreSite(STORE_ID, OWNER_ID, {
    action: "save",
    revision: 0,
    site,
  });
  await expect(
    manageStoreSite(STORE_ID, randomUUID(), {
      action: "delete",
      revision: 1,
      confirm_name: site.name,
    }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    manageStoreSite(STORE_ID, OWNER_ID, {
      action: "delete",
      revision: 1,
      confirm_name: "Wrong",
    }),
  ).rejects.toMatchObject({ status: 400 });
  await manageStoreSite(STORE_ID, OWNER_ID, {
    action: "delete",
    revision: 1,
    confirm_name: site.name,
  });
  expect(state.stores[0].site_draft).toBeNull();
  expect(state.products).toHaveLength(1);
});

it("adds a CJ product or a draft store to a storefront only with build permission, and only in its own workspace", async () => {
  const reader = await token(["read"]);
  const readNames = (await rpc(reader, "tools/list")).body.result.tools.map((v: { name: string }) => v.name);
  expect(readNames).not.toContain("add_cj_product_to_storefront");
  const t = await token(["read", "build"]);
  const names = (await rpc(t, "tools/list")).body.result.tools.map((v: { name: string }) => v.name);
  expect(names).toEqual(expect.arrayContaining(["add_cj_product_to_storefront", "move_store_to_storefront", "save_storefront_details"]));
  const front = seedStorefront(starterSite("Mine", "catalog"), STORE_ID, false);
  const foreign = seedStorefront(starterSite("Theirs", "catalog"), "5e46ab45-1909-4087-81f2-1004d7c46689", false);
  const draft = seedProduct({ storefront_id: null, kind: "physical", status: "draft" });
  expect((await call(t, "move_store_to_storefront", { product_id: draft.id, storefront_id: foreign.id })).isError).toBe(true);
  expect((await call(t, "move_store_to_storefront", { product_id: draft.id, storefront_id: front.id })).isError).toBeFalsy();
  expect(state.products.find((p) => p.id === draft.id)!.storefront_id).toBe(front.id);
});
