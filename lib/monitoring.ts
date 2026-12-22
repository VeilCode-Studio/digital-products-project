import type { BrowserOptions, ErrorEvent, ExhaustiveDataCollection, Log } from "@sentry/nextjs";

type SentSpan = Parameters<NonNullable<BrowserOptions["beforeSendSpan"]>>[0];

// Sentry settings shared by the browser and the server. It runs on production and staging only: next.config.ts
// fills MONITORED_ENV when the site is built, and an empty value leaves Sentry off (local work, tests).

/** Public by design: it only lets a page send reports in, never read them. */
const DSN = "https://b4703d547a8790345807a7ca4fed7b88@o4508187917287424.ingest.de.sentry.io/4512647391608912";
const environment = process.env.MONITORED_ENV ?? "";

// What Sentry may gather by itself: nothing that identifies a shopper or a merchant.
const dataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: { allow: ["user-agent"] }, response: false },
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 5,
} satisfies ExhaustiveDataCollection;

/** Hides what an address or message can carry: query strings (download, sign-in and database filters), secret links and emails. */
export function scrubText(text: string) {
  return text
    .replace(/(\/preview\/storefront\/|\/api\/webhooks\/cj\/)[^/?#\s"'<>]+/g, "$1[hidden]")
    .replace(/((?:https?:\/\/|\/)[^\s?#"'<>]*)[?#][^\s"'<>]*/g, "$1")
    .replace(/[\w.+-]+(?:@|%40)[\w-]+(?:\.[\w-]+)+/g, "[email]");
}
function scrub<T>(value: T, depth = 0): T {
  if (typeof value === "string") return scrubText(value) as T;
  if (!value || typeof value !== "object" || depth > 6) return value;
  if (Array.isArray(value)) return value.map((item) => scrub(item, depth + 1)) as T;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !/^(url|http)\.(query|fragment)$|^query_string$/.test(key))
    .map(([key, item]) => [key, scrub(item, depth + 1)])) as T;
}

/** Everything in an error report that can hold text from a request; stack traces are code and stay as they are. */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  for (const exception of event.exception?.values ?? []) if (exception.value) exception.value = scrubText(exception.value);
  if (event.message) event.message = scrubText(event.message);
  if (event.transaction) event.transaction = scrubText(event.transaction);
  event.request = scrub(event.request);
  event.breadcrumbs = scrub(event.breadcrumbs);
  event.extra = scrub(event.extra);
  event.contexts = scrub(event.contexts);
  event.tags = scrub(event.tags);
  return event;
}

export const monitoring = {
  dsn: DSN,
  enabled: environment !== "",
  environment: environment || "development",
  // Staging is quiet, so every request there is timed; production times one in ten.
  tracesSampleRate: environment === "production" ? 0.1 : 1,
  dataCollection,
  beforeSend: scrubEvent,
  beforeSendSpan: (span: SentSpan) => ({ ...span, name: scrubText(span.name), attributes: scrub(span.attributes) }),
  beforeSendLog: (log: Log) => ({ ...log, message: scrubText(String(log.message)) as Log["message"], attributes: scrub(log.attributes) }),
};
