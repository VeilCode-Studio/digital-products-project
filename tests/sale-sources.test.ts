import { describe, expect, it } from "vitest";
import { arrivalFrom, arrivalFromCookie, ARRIVAL_COOKIE, saleSource } from "../lib/arrival";
import { tagCampaignLinks } from "../lib/campaigns";

const base = { affiliate: null, linkSlug: null, discountCode: null, popupCodes: new Set<string>(), arrival: null, createdAt: "2026-12-21T10:00:00Z" };

describe("where a shopper arrived from", () => {
  it("keeps link tags, ad clicks and outside referrers, and ignores the store itself", () => {
    expect(arrivalFrom("?utm_source=Pinterest&utm_campaign=Winter", "", "shop.example")).toMatchObject({ source: "pinterest", campaign: "winter" });
    expect(arrivalFrom("?ttclid=abc", "", "shop.example")).toMatchObject({ click: "tiktok" });
    expect(arrivalFrom("", "https://www.pinterest.com/pin/1", "shop.example")).toMatchObject({ referrer: "pinterest.com" });
    expect(arrivalFrom("", "https://shop.example/p/x", "shop.example")).toBeNull();
    expect(arrivalFrom("", "https://checkout.stripe.com/c/pay", "shop.example")).toBeNull();
  });
  it("reads only well-formed values back from the cookie", () => {
    const arrival = arrivalFrom("?utm_source=ig", "", "shop.example")!;
    expect(arrivalFromCookie(`a=1; ${ARRIVAL_COOKIE}=${encodeURIComponent(JSON.stringify(arrival))}`)).toMatchObject({ source: "ig" });
    expect(arrivalFromCookie(`${ARRIVAL_COOKIE}=not-json`)).toBeNull();
    expect(arrivalFromCookie(`${ARRIVAL_COOKIE}=${encodeURIComponent(JSON.stringify({ click: "evil" }))}`)).toBeNull();
  });
});

describe("the source a sale is credited to", () => {
  it("prefers the most specific signal", () => {
    const arrival = arrivalFrom("?utm_source=pinterest", "", "s.example");
    expect(saleSource({ ...base, affiliate: "maya", arrival }).source).toBe("affiliate");
    expect(saleSource({ ...base, discountCode: "welcome10", popupCodes: new Set(["WELCOME10"]), arrival }).source).toBe("popup");
    expect(saleSource({ ...base, linkSlug: "bio", arrival })).toEqual({ source: "short_link", detail: "bio" });
    expect(saleSource({ ...base, arrival }).source).toBe("pinterest");
    expect(saleSource({ ...base, arrival: arrivalFrom("?utm_source=email&utm_medium=email&utm_campaign=winter-sale", "", "s.example") })).toEqual({ source: "email", detail: "winter-sale" });
    expect(saleSource({ ...base, arrival: arrivalFrom("", "https://l.instagram.com/", "s.example") }).source).toBe("meta");
    expect(saleSource({ ...base, arrival: arrivalFrom("", "https://blog.example/post", "s.example") })).toEqual({ source: "other_site", detail: "blog.example" });
    expect(saleSource({ ...base, discountCode: "SPRING" })).toEqual({ source: "discount", detail: "SPRING" });
    expect(saleSource(base).source).toBe("direct");
    expect(saleSource({ ...base, createdAt: "2026-12-01T10:00:00Z" }).source).toBe("untracked");
  });
});

describe("email campaign links", () => {
  it("tags links to the store and leaves other sites alone", () => {
    const products = [{ id: "p", name: "P", tagline: "", price: 100, currency: "usd", image: null, url: "https://shop.example/p/x" }];
    const own = tagCampaignLinks({ subject: "Winter Sale!", button_url: "https://shop.example/sale" }, products);
    expect(own.products[0].url).toBe("https://shop.example/p/x?utm_source=email&utm_medium=email&utm_campaign=winter-sale");
    expect(own.campaign.button_url).toContain("utm_campaign=winter-sale");
    expect(tagCampaignLinks({ subject: "Hi", button_url: "https://youtube.com/watch" }, products).campaign.button_url).toBe("https://youtube.com/watch");
  });
});
