import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedOrder, state, stripeTaxRegistrations, taxRegistrationsCreate, taxSettingsRetrieve, taxSettingsUpdate } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { addRegistration, endRegistration, registrationParams, saveHeadOffice, taxOverview } from "../lib/tax-setup";
import { reportCsv, taxActivity, taxReport } from "../lib/tax-report";
import { buyerLocation } from "../lib/tax";
import { thresholdState, usThreshold } from "../lib/tax-shared";

beforeEach(() => {
  resetFakes();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
const store = () => state.stores.find((row) => row.id === STORE_ID) as { collect_tax?: boolean };
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

describe("registrations", () => {
  it("maps each kind to Stripe's options and refuses anything else", () => {
    expect(registrationParams("us_state", "tx")).toMatchObject({ country: "US", country_options: { us: { state: "TX", type: "state_sales_tax" } }, active_from: "now" });
    expect(registrationParams("gb", undefined)).toMatchObject({ country: "GB", country_options: { gb: { type: "standard" } } });
    expect(registrationParams("eu_oss_non_union", "IE")).toMatchObject({ country: "IE", country_options: { ie: { type: "oss_non_union" } } });
    expect(registrationParams("eu_standard", "de")).toMatchObject({ country: "DE", country_options: { de: { type: "standard", standard: { place_of_supply_scheme: "standard" } } } });
    expect(registrationParams("ca_simplified", null)).toMatchObject({ country: "CA", country_options: { ca: { type: "simplified" } } });
    expect(() => registrationParams("us_state", "ZZ")).toThrow(/state/);
    expect(() => registrationParams("eu_standard", "GB")).toThrow(/EU country/);
    expect(() => registrationParams("vat_everywhere", "GB")).toThrow(/kind/);
  });

  it("adds the first one, switches collection on, refuses a duplicate, and stops one", async () => {
    await addRegistration(STORE_ID, { kind: "us_state", place: "TX" });
    expect(store().collect_tax).toBe(true);
    expect(taxRegistrationsCreate).toHaveBeenCalledTimes(1);
    await expect(addRegistration(STORE_ID, { kind: "us_state", place: "TX" })).rejects.toMatchObject({ status: 409 });
    const overview = await taxOverview(STORE_ID);
    expect(overview.registrations.map((r) => r.label)).toEqual(["Texas · Sales tax"]);
    await endRegistration(STORE_ID, stripeTaxRegistrations[0].id);
    expect((await taxOverview(STORE_ID)).registrations).toEqual([]);
  });

  it("won't end a registration from someone else's account, or a malformed id", async () => {
    await expect(endRegistration(STORE_ID, "taxreg_notmine")).rejects.toMatchObject({ status: 404 });
    await expect(endRegistration(STORE_ID, "../x")).rejects.toMatchObject({ status: 400 });
  });
});

describe("business address", () => {
  it("saves the head office and puts tax on top of prices when nothing was chosen", async () => {
    await saveHeadOffice(STORE_ID, { line1: "1 High St", city: "Leeds", postal_code: "LS1 1AA", country: "gb" });
    expect(taxSettingsUpdate.mock.calls[0][0]).toEqual({ head_office: { address: { line1: "1 High St", city: "Leeds", postal_code: "LS1 1AA", country: "GB" } }, defaults: { tax_behavior: "exclusive" } });
  });
  it("keeps a tax behavior the merchant already chose, and needs street, city and country", async () => {
    taxSettingsRetrieve.mockResolvedValue({ status: "active", defaults: { tax_behavior: "inclusive" } });
    await saveHeadOffice(STORE_ID, { line1: "1 Rue", city: "Paris", country: "FR" });
    expect(taxSettingsUpdate.mock.calls[0][0]).not.toHaveProperty("defaults");
    await expect(saveHeadOffice(STORE_ID, { line1: "1 Rue", country: "FR" })).rejects.toMatchObject({ status: 400 });
  });
});

describe("where buyers are", () => {
  it("prefers the shipping address, then Stripe's shipping details, then billing", () => {
    expect(buyerLocation({ customer_details: { address: { country: "gb" } } }, { country: "US", state: "tx" })).toEqual({ buyer_country: "US", buyer_region: "TX" });
    expect(buyerLocation({ customer_details: { address: { country: "de", state: null } } })).toEqual({ buyer_country: "DE" });
    expect(buyerLocation({ customer_details: { address: { country: "Germany" } } })).toEqual({});
    expect(buyerLocation({ customer_details: { address: { country: "US", state: "<script>" } } })).toEqual({ buyer_country: "US" });
  });
});

describe("thresholds", () => {
  it("knows the usual and the exceptional US thresholds", () => {
    expect(usThreshold("TX")).toBe(500_000);
    expect(usThreshold("OH")).toBe(100_000);
    expect(usThreshold("OR")).toBeNull();
    expect(thresholdState(9_000_000, 100_000, false)).toBe("near");
    expect(thresholdState(10_000_000, 100_000, false)).toBe("over");
    expect(thresholdState(10_000_000, 100_000, true)).toBe("registered");
  });

  it("adds up the last year's sales by place, before tax and refunds, and flags what's close", async () => {
    seedOrder({ amount_total: 9_000_000, tax_amount: 0, buyer_country: "US", buyer_region: "OH", created_at: daysAgo(30) } as never);
    seedOrder({ amount_total: 2_000_000, buyer_country: "US", buyer_region: "TX", created_at: daysAgo(10) } as never);
    seedOrder({ amount_total: 5_000, shipping_address: { country: "US", state: "TX" }, created_at: daysAgo(5) } as never);
    seedOrder({ amount_total: 10_800, tax_amount: 800, buyer_country: "IE", created_at: daysAgo(3) } as never);
    seedOrder({ amount_total: 5_000, created_at: daysAgo(2) } as never);
    seedOrder({ amount_total: 99_999_999, buyer_country: "US", buyer_region: "OH", created_at: daysAgo(400) } as never);
    seedOrder({ amount_total: 5_000, currency: "eur", buyer_country: "FR", created_at: daysAgo(1) } as never);
    seedOrder({ amount_total: 5_000, buyer_country: "US", buyer_region: "OH", created_at: daysAgo(1), store_id: "other-store" } as never);
    const oss = [{ id: "taxreg_1", country: "IE", region: null, label: "Ireland · EU One Stop Shop (non-EU business)", status: "active" as const, since: 0, until: null }];
    const activity = await taxActivity(STORE_ID, oss);
    const by = (region: string | null, country = "US") => activity.locations.find((l) => l.country === country && l.region === region)!;
    expect(by("OH")).toMatchObject({ orders: 1, sales: 9_000_000, threshold: 100_000, state: "near" });
    expect(by("TX")).toMatchObject({ orders: 2, sales: 2_005_000, threshold: 500_000, state: "watch" });
    expect(by(null, "IE")).toMatchObject({ sales: 10_000, tax: 800, registered: true, state: "registered" });
    expect(activity.locations[0].region).toBe("OH");
    expect(activity.unknownOrders).toBe(1);
    expect(activity.otherCurrencyOrders).toBe(1);
  });
});

describe("tax report", () => {
  it("groups by month, place and currency, inside the months asked for", async () => {
    seedOrder({ amount_total: 10_800, tax_amount: 800, buyer_country: "US", buyer_region: "TX", created_at: "2026-10-05T10:00:00Z" } as never);
    seedOrder({ amount_total: 21_600, tax_amount: 1_600, refunded_amount: 5_000, buyer_country: "US", buyer_region: "TX", created_at: "2026-10-20T10:00:00Z" } as never);
    seedOrder({ amount_total: 12_000, tax_amount: 2_000, currency: "gbp", buyer_country: "GB", created_at: "2026-11-01T00:00:00Z" } as never);
    seedOrder({ amount_total: 5_000, buyer_country: "US", buyer_region: "TX", created_at: "2026-12-01T00:00:00Z" } as never);
    const rows = await taxReport(STORE_ID, "2026-10", "2026-11");
    expect(rows).toEqual([
      { month: "2026-11", country: "GB", region: null, place: "United Kingdom", currency: "GBP", orders: 1, sales: 10_000, refunds: 0, tax: 2_000 },
      { month: "2026-10", country: "US", region: "TX", place: "Texas", currency: "USD", orders: 2, sales: 30_000, refunds: 5_000, tax: 2_400 },
    ]);
    const csv = reportCsv(rows);
    expect(csv.split("\r\n")[0]).toBe("Month,Country,State/region,Place,Currency,Orders,Sales before tax,Refunded,Tax collected");
    expect(csv).toContain("2026-10,US,TX,Texas,USD,2,300.00,50.00,24.00");
  });
  it("neutralises spreadsheet formulas in place names", () => {
    const csv = reportCsv([{ month: "2026-10", country: null, region: null, place: "=HYPERLINK(1)", currency: "USD", orders: 1, sales: 0, refunds: 0, tax: 0 }]);
    expect(csv).toContain("'=HYPERLINK(1)");
  });
});
