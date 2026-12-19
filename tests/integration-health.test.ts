import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { alertDue, buildIntegrationEmail, isAccessFailure } from "../lib/integration-health";
import { HttpError } from "../lib/http";

describe("isAccessFailure", () => {
  it("flags a disabled CJ API and a rejected key", () => {
    expect(isAccessFailure(new HttpError(502, "CJ: Your API access has been disabled, please contact your agent."))).toBe(true);
    expect(isAccessFailure(new HttpError(502, "CJ didn't accept the API key. Check CJ_API_KEY in this environment."))).toBe(true);
    expect(isAccessFailure(new HttpError(403, "CJ: Forbidden"))).toBe(true);
  });
  it("ignores missing products, rate limits, outages and other errors", () => {
    expect(isAccessFailure(new HttpError(502, "CJ: product not found"))).toBe(false);
    expect(isAccessFailure(new HttpError(502, "CJ: This product has been disabled"))).toBe(false);
    expect(isAccessFailure(new HttpError(429, "CJ is limiting requests right now."))).toBe(false);
    expect(isAccessFailure(new HttpError(504, "Couldn't reach CJ."))).toBe(false);
    expect(isAccessFailure(new Error("API access has been disabled"))).toBe(false);
  });
});

describe("alertDue", () => {
  const now = Date.parse("2026-12-19T12:00:00Z");
  it("sends the first alert, then at most once a day", () => {
    expect(alertDue(null, now)).toBe(true);
    expect(alertDue(new Date(now - 3600_000).toISOString(), now)).toBe(false);
    expect(alertDue(new Date(now - 86_400_000).toISOString(), now)).toBe(true);
  });
});

describe("buildIntegrationEmail", () => {
  it("explains the impact and the fix, and escapes CJ's message", () => {
    const mail = buildIntegrationEmail({ provider: "cj", kind: "failing", message: "CJ: <b>disabled</b>", since: "2026-12-14T08:00:00Z", link: "https://example.com/admin/platform#integrations" });
    expect(mail.subject).toBe("Action needed: CJ Dropshipping stopped working");
    expect(mail.html).toContain("&#60;b&#62;disabled");
    expect(mail.html).not.toContain("<b>disabled");
    expect(mail.text).toContain("CJ_API_KEY");
    expect(mail.text).toContain("https://example.com/admin/platform#integrations");
  });
  it("has a short recovery email", () => {
    expect(buildIntegrationEmail({ provider: "cj", kind: "recovered", message: "", since: null, link: "https://x.test" }).subject).toBe("CJ Dropshipping is working again");
  });
});
