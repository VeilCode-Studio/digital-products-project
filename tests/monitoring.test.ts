import { describe, expect, it } from "vitest";
import type { ErrorEvent } from "@sentry/nextjs";
import { monitoring, scrubEvent, scrubText } from "@/lib/monitoring";

describe("what an error report may carry", () => {
  it("stays off outside production and staging", () => {
    expect(monitoring.enabled).toBe(false);
  });
  it("hides query strings, secret links and email addresses", () => {
    expect(scrubText("GET https://pod.example.com/api/download?token=abc123 failed")).toBe("GET https://pod.example.com/api/download failed");
    expect(scrubText("/preview/storefront/s3cret-token/shop")).toBe("/preview/storefront/[hidden]/shop");
    expect(scrubText("/api/webhooks/cj/s3cret-key")).toBe("/api/webhooks/cj/[hidden]");
    expect(scrubText("No customer jane.doe+x@example.co.uk")).toBe("No customer [email]");
    expect(scrubText("/rest/v1/orders?customer_email=eq.jane%40example.com")).toBe("/rest/v1/orders");
  });
  it("leaves ordinary text and stack traces alone", () => {
    expect(scrubText("Cannot read properties of undefined (reading 'id')")).toBe("Cannot read properties of undefined (reading 'id')");
    const frames = [{ filename: "app/page.tsx?x", lineno: 3 }];
    const event = scrubEvent({ type: undefined, exception: { values: [{ type: "Error", value: "for a@b.com", stacktrace: { frames } }] } } as ErrorEvent);
    expect(event.exception?.values?.[0].value).toBe("for [email]");
    expect(event.exception?.values?.[0].stacktrace?.frames).toEqual(frames);
  });
  it("cleans the request, breadcrumbs and extras of an event", () => {
    const event = scrubEvent({ type: undefined,
      request: { url: "https://shop.example.com/thank-you?session_id=cs_1", query_string: "session_id=cs_1" },
      breadcrumbs: [{ category: "fetch", data: { url: "/api/download?token=t", "http.query": "?token=t" } }],
      extra: { note: "sent to a@b.com" },
    } as ErrorEvent);
    expect(JSON.stringify(event)).not.toMatch(/cs_1|token=|a@b\.com/);
    expect(event.request?.url).toBe("https://shop.example.com/thank-you");
  });
});
