import "server-only";
import { AwsClient } from "aws4fetch";
import { getDeployment } from "./env";

// Amazon SES, which sends every marketing email from a shop's own domain (lib/marketing-send.ts). Order
// emails stay on Resend. Requests are signed by hand-sized aws4fetch instead of the AWS SDK. Nothing here
// retries: a send that might have gone out must never be sent again.
//
// Three settings turn it on: SES_ACCESS_KEY_ID, SES_SECRET_ACCESS_KEY and SES_EVENTS_TOPIC_ARN (the SNS topic
// bounces arrive on, which also names the region and account). docs/email-automations.md has the setup.

/** Created once in the AWS account; reports bounces and complaints to the topic. */
export const SES_CONFIGURATION_SET = "podstore-marketing";

export class SesError extends Error {
  constructor(public code: string, public status: number, message: string) { super(message); }
  /** The request was refused before sending, so the same email can safely be tried again later. */
  get throttled() { return this.status === 429 || this.code === "TooManyRequestsException" || this.code === "LimitExceededException"; }
  /** No clear answer: the email may or may not have gone out. */
  get uncertain() { return this.status === 0 || this.status >= 500; }
  /** A refusal of this one email's content or recipient, rather than of the shop or the account. */
  get recipientOnly() { return this.code === "MessageRejected" || this.code === "BadRequestException"; }
}

/** A setting as it was meant: pasted spaces and quotes around it don't count. */
const setting = (value: string | undefined) => value?.trim().replace(/^(["'])(.*)\1$/, "$2").trim() || undefined;
const TOPIC = /^arn:aws:sns:([a-z0-9-]+):(\d{12}):[A-Za-z0-9_-]+$/;

/** Which settings stop SES from being on, by name only: never any part of a value. */
export function sesSettingsProblem(): string | null {
  const key = setting(process.env.SES_ACCESS_KEY_ID), secret = setting(process.env.SES_SECRET_ACCESS_KEY), topic = setting(process.env.SES_EVENTS_TOPIC_ARN);
  const problems = [!key && "SES_ACCESS_KEY_ID is empty", !secret && "SES_SECRET_ACCESS_KEY is empty",
    !topic ? "SES_EVENTS_TOPIC_ARN is empty" : !TOPIC.test(topic) && "SES_EVENTS_TOPIC_ARN is not an SNS topic address"].filter(Boolean);
  return problems.length ? problems.join("; ") : null;
}

export function sesConfig() {
  const accessKeyId = setting(process.env.SES_ACCESS_KEY_ID), secretAccessKey = setting(process.env.SES_SECRET_ACCESS_KEY), topicArn = setting(process.env.SES_EVENTS_TOPIC_ARN);
  const topic = TOPIC.exec(topicArn ?? "");
  return accessKeyId && secretAccessKey && topic ? { accessKeyId, secretAccessKey, topicArn: topicArn!, region: topic[1], account: topic[2] } : null;
}

async function ses<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: object): Promise<T> {
  const config = sesConfig();
  if (!config) throw new SesError("NotConfigured", 503, "Email sending isn't switched on yet.");
  const client = new AwsClient({ accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey, region: config.region, service: "ses", retries: 0 });
  const signed = await client.sign(`https://email.${config.region}.amazonaws.com/v2/email/${path}`, {
    method, headers: { "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let response: Response;
  try { response = await fetch(signed, { cache: "no-store", signal: AbortSignal.timeout(12_000) }); }
  catch { throw new SesError("NoResponse", 0, "Amazon SES did not answer."); }
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const code = (response.headers.get("x-amzn-errortype") ?? String(data.__type ?? "")).split(":")[0].split("#").pop() || `Http${response.status}`;
    throw new SesError(code, response.status, String(data.message ?? data.Message ?? "Amazon SES refused the request.").slice(0, 300));
  }
  return data as T;
}
/** Creating something that is already there is a success: a retry after a timeout picks up where it stopped. */
async function ensure(work: Promise<unknown>) {
  try { await work; } catch (error) { if (!(error instanceof SesError && error.code === "AlreadyExistsException")) throw error; }
}

export type SesIdentity = { verified: boolean; dkim: string; tokens: string[]; zone: string };
type RawIdentity = { VerifiedForSendingStatus?: boolean; DkimAttributes?: { Status?: string; Tokens?: string[]; SigningHostedZone?: string } };

/** Null when SES doesn't know the domain. */
export async function getIdentity(domain: string): Promise<SesIdentity | null> {
  try {
    const raw = await ses<RawIdentity>("GET", `identities/${encodeURIComponent(domain)}`);
    const dkim = raw.DkimAttributes?.Status ?? "NOT_STARTED";
    return { verified: raw.VerifiedForSendingStatus === true, dkim, tokens: raw.DkimAttributes?.Tokens ?? [], zone: raw.DkimAttributes?.SigningHostedZone || "dkim.amazonses.com" };
  } catch (error) {
    if (error instanceof SesError && error.code === "NotFoundException") return null;
    throw error;
  }
}

export const bounceDomain = (domain: string) => `bounce.${domain}`;

/** Registers a sending domain and puts it in its shop's own compartment (tenant), so reputations stay apart. */
export async function createIdentity(domain: string, tenant: string) {
  const config = sesConfig();
  if (!config) throw new SesError("NotConfigured", 503, "Email sending isn't switched on yet.");
  await ensure(ses("POST", "identities", { EmailIdentity: domain, ConfigurationSetName: SES_CONFIGURATION_SET }));
  await ses("PUT", `identities/${encodeURIComponent(domain)}/mail-from`, { MailFromDomain: bounceDomain(domain), BehaviorOnMxFailure: "USE_DEFAULT_VALUE" });
  await ensure(ses("POST", "tenants", { TenantName: tenant, SuppressionAttributes: { SuppressedReasons: ["BOUNCE", "COMPLAINT"], SuppressionScope: "TENANT" } }));
  const arn = (resource: string) => `arn:aws:ses:${config.region}:${config.account}:${resource}`;
  await ensure(ses("POST", "tenants/resources", { TenantName: tenant, ResourceArn: arn(`identity/${domain}`) }));
  await ensure(ses("POST", "tenants/resources", { TenantName: tenant, ResourceArn: arn(`configuration-set/${SES_CONFIGURATION_SET}`) }));
}

/** Best effort: a leftover identity costs nothing and can't send for anyone. */
export async function deleteIdentity(domain: string) {
  await ses("DELETE", `identities/${encodeURIComponent(domain)}`).catch(() => {});
}

export type SesEmail = {
  from: string; to: string; replyTo: string; subject: string; html: string; text: string; tenant: string;
  headers?: Record<string, string>;
  /** The email_sends row, echoed back with a bounce or complaint. */
  sendId?: string;
};
export async function sendSesEmail(email: SesEmail): Promise<string | null> {
  const part = (Data: string) => ({ Data, Charset: "UTF-8" });
  const { MessageId } = await ses<{ MessageId?: string }>("POST", "outbound-emails", {
    FromEmailAddress: email.from, Destination: { ToAddresses: [email.to] }, ReplyToAddresses: [email.replyTo],
    Content: { Simple: {
      Subject: part(email.subject), Body: { Html: part(email.html), Text: part(email.text) },
      ...(email.headers ? { Headers: Object.entries(email.headers).map(([Name, Value]) => ({ Name, Value })) } : {}),
    } },
    ConfigurationSetName: SES_CONFIGURATION_SET, TenantName: email.tenant,
    ...(email.sendId ? { EmailTags: [{ Name: "send_id", Value: email.sendId }] } : {}),
  });
  return MessageId ?? null;
}

/**
 * Where shop-domain sending stands. "off": not set up. "waiting": Amazon hasn't approved the account, so only
 * addresses verified with Amazon can be reached. "live": shops can send. Outside production "live" only ever
 * reaches the email allowlist.
 */
export type MarketingState = { state: "off" | "waiting" | "live"; perSecond: number };
let cached: { at: number; value: MarketingState } | null = null;
export const forgetMarketingState = () => { cached = null; };

export async function marketingState(): Promise<MarketingState> {
  if (!sesConfig()) return { state: "off", perSecond: 1 };
  if (cached && Date.now() - cached.at < 5 * 60_000) return cached.value;
  const account = await ses<{ ProductionAccessEnabled?: boolean; SendingEnabled?: boolean; SendQuota?: { MaxSendRate?: number } }>("GET", "account");
  const open = account.SendingEnabled !== false && (account.ProductionAccessEnabled === true || !getDeployment().production);
  const value: MarketingState = { state: open ? "live" : "waiting", perSecond: Math.max(1, Math.floor(account.SendQuota?.MaxSendRate ?? 1)) };
  cached = { at: Date.now(), value };
  return value;
}
