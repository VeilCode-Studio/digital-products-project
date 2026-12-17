import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { buildExpiryEmail, dueNotice } from "../lib/subscription-expiry";

const DAY = 86_400_000;
const now = Date.parse("2026-12-17T12:00:00Z");

describe("dueNotice", () => {
  it("is quiet until three days out", () => {
    expect(dueNotice(now + 4 * DAY, now)).toBeNull();
    expect(dueNotice(now + 3 * DAY, now)).toBe("soon");
    expect(dueNotice(now + 2 * DAY, now)).toBe("soon");
  });
  it("sends the final notice in the last day", () => {
    expect(dueNotice(now + DAY, now)).toBe("final");
    expect(dueNotice(now + 3600_000, now)).toBe("final");
  });
  it("sends the expired notice for three days after, then stops", () => {
    expect(dueNotice(now - 1, now)).toBe("expired");
    expect(dueNotice(now - 2 * DAY, now)).toBe("expired");
    expect(dueNotice(now - 4 * DAY, now)).toBeNull();
  });
});

describe("buildExpiryEmail", () => {
  it("tells the owner their stores go offline and escapes the store name", () => {
    const soon = buildExpiryEmail({ kind: "soon", storeName: "A <b>Shop</b>", end: Date.now() + 2 * DAY, trial: true, link: "https://example.com/admin/billing" });
    expect(soon.subject).toMatch(/free trial ends in \d+ days/);
    expect(soon.html).toContain("go offline");
    expect(soon.html).not.toContain("<b>Shop</b>");
    const gone = buildExpiryEmail({ kind: "expired", storeName: "Zipper", end: Date.now() - DAY, trial: false, link: "https://example.com/admin/billing" });
    expect(gone.subject).toBe("Zipper is now offline");
    expect(gone.html).toContain("https://example.com/admin/billing");
  });
});
