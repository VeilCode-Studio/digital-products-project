import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { resetFakes, seedPhysicalStore, seedProduct, seedStorefront, state } from "./fakes";
import { POST as offerRoute } from "../app/api/cart/offer/route";
import { checkBagOffer } from "../lib/bag-offer";
import { canOffer, canPick, optionGroups, pick, pickedLook, pickedVariant } from "../lib/option-picks";
import { siteDomainPath } from "../lib/site-domain-rules";
import { siteProducts } from "../lib/site-products";
import { STORE_ID } from "../lib/store-config";
import { starterSite, type SiteProduct } from "../lib/store-site";

const variant = (id: string, options: Record<string, string>, extra: Partial<SiteProduct["variants"][number]> = {}) => ({
  id, label: Object.values(options).join(" / "), price: 2500, image: null, options, ...extra,
});
const tee = (variants: SiteProduct["variants"]): SiteProduct => ({
  id: "tee", slug: "tee", href: "/s/tee", name: "Tee", tagline: "", kind: "physical", image: "tee.jpg",
  price: 2500, currency: "usd", draft: false, variants,
});

describe("choosing options in the bag offer", () => {
  const variants = [
    variant("black-s", { Size: "S", Color: "Black", Material: "Cotton" }, { image: "black.jpg" }),
    variant("black-m", { Size: "M", Color: "Black", Material: "Cotton" }, { image: "black.jpg", price: 2700 }),
    variant("cream-s", { Size: "S", Color: "Cream", Material: "Cotton" }),
    variant("cream-m", { Size: "M", Color: "Cream", Material: "Cotton" }, { soldOut: true }),
    variant("sage-s", { Size: "S", Color: "Sage", Material: "Cotton" }, { soldOut: true }),
  ];
  const groups = optionGroups(variants);

  it("asks for colour, then size, and never for an option every variant shares", () => {
    expect(groups).toEqual([
      { name: "Color", values: ["Black", "Cream", "Sage"] },
      { name: "Size", values: ["S", "M"] },
    ]);
    expect(optionGroups([variants[0]])).toEqual([]);
  });

  it("falls back to the variants' own names when options can't tell them apart", () => {
    const plain = [{ ...variants[0], options: undefined, label: "Small" }, { ...variants[1], options: undefined, label: "Large" }];
    const byName = optionGroups(plain);
    expect(byName).toEqual([{ name: "Option", values: ["Small", "Large"] }]);
    expect(pickedVariant(plain, byName, { Option: "Large" })?.id).toBe("black-m");
  });

  it("picks nothing by itself and refuses sold-out combinations", () => {
    expect(pickedVariant(variants, groups, {})).toBeNull();
    expect(pickedVariant(variants, groups, { Color: "Black" })).toBeNull();
    expect(pickedVariant(variants, groups, { Color: "Black", Size: "M" })?.id).toBe("black-m");
    expect(pickedVariant(variants, groups, { Color: "Cream", Size: "M" })).toBeNull();
    expect(canPick(variants, groups, {}, "Color", "Sage")).toBe(false);
    expect(canPick(variants, groups, { Color: "Cream" }, "Size", "M")).toBe(false);
    expect(canPick(variants, groups, { Color: "Black" }, "Size", "M")).toBe(true);
  });

  it("lets go of a size the new colour doesn't have, and keeps one it does", () => {
    expect(pick(variants, groups, { Color: "Black", Size: "M" }, "Color", "Cream")).toEqual({
      picks: { Color: "Cream" }, dropped: [{ name: "Size", value: "M" }],
    });
    expect(pick(variants, groups, { Color: "Black", Size: "S" }, "Color", "Cream")).toEqual({
      picks: { Color: "Cream", Size: "S" }, dropped: [],
    });
  });

  it("shows the photo and price of what's picked so far", () => {
    const product = tee(variants);
    expect(pickedLook(product, groups, {})).toEqual({ image: "tee.jpg", low: 2500, from: true });
    expect(pickedLook(product, groups, { Color: "Black", Size: "M" })).toEqual({ image: "black.jpg", low: 2700, from: false });
    expect(pickedLook(product, groups, { Color: "Cream" })).toEqual({ image: "tee.jpg", low: 2500, from: false });
  });

  it("hides a product with nothing left to buy", () => {
    expect(canOffer(tee(variants))).toBe(true);
    expect(canOffer(tee(variants.slice(3)))).toBe(false);
    expect(canOffer({ ...tee(variants), price: null })).toBe(false);
    expect(canOffer(undefined)).toBe(false);
  });
});

describe("checking the offer when it's added", () => {
  beforeEach(resetFakes);

  function shop() {
    const { product } = seedPhysicalStore();
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "order_bump" });
    const row = seedStorefront({ ...starterSite("Shop", "catalog"), productIds: [product.id], bagOffer: { productId: product.id, headline: "" } });
    const own = state.product_variants.find((v) => v.product_id === product.id)!;
    return { product, own, row };
  }

  it("answers with the server's price, and refuses what can't be bought", async () => {
    const { product, own } = shop();
    own.price_amount = 3150;
    expect(await checkBagOffer(STORE_ID, undefined, product.id, own.id)).toEqual({ price: 3150 });
    await expect(checkBagOffer(STORE_ID, undefined, product.id, null)).rejects.toMatchObject({ status: 400 });
    await expect(checkBagOffer(STORE_ID, undefined, product.id, randomUUID())).rejects.toMatchObject({ status: 409 });
    own.stock = 0;
    await expect(checkBagOffer(STORE_ID, undefined, product.id, own.id)).rejects.toMatchObject({ status: 409, message: "That option just sold out." });
  });

  it("refuses products that aren't the offer, drafts and other workspaces", async () => {
    const { product, own } = shop();
    const other = seedProduct();
    await expect(checkBagOffer(STORE_ID, undefined, other.id, null)).rejects.toMatchObject({ status: 409 });
    await expect(checkBagOffer(randomUUID(), undefined, product.id, own.id)).rejects.toBeTruthy();
    state.products.find((p) => p.id === product.id)!.status = "draft";
    await expect(checkBagOffer(STORE_ID, undefined, product.id, own.id)).rejects.toMatchObject({ status: 409 });
  });

  it("works through its route, on a store's own domain too", async () => {
    const { product, own } = shop();
    const response = await offerRoute(new Request("https://delivery.example.com/api/cart/offer", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storeId: STORE_ID, productId: product.id, variantId: own.id }),
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ price: own.price_amount });
    expect(siteDomainPath("/api/cart/offer", STORE_ID)).toBe("/api/cart/offer");
  });

  it("sends option names to live pages for the offered product only", async () => {
    const { product, row } = shop();
    const site = { ...row.site_published!, id: row.id };
    expect((await siteProducts(STORE_ID, true, "", site)).find((p) => p.id === product.id)!.variants[0].options).toBeDefined();
    expect((await siteProducts(STORE_ID, true, "", { ...site, bagOffer: null })).find((p) => p.id === product.id)!.variants[0].options).toBeUndefined();
  });
});
