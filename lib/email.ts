import "server-only";
import { emailButton } from "./email-button";
import { shopEmail } from "./shop-email";
import type { ShopIdentity } from "./shop-identity";
import { senderName } from "./physical-email";
import { Resend } from "resend";
import { getDeployment, getEnv } from "./env";
import { emailAllowed } from "./deployment-rules";
import type { Product } from "./products";
import { MAX_DOWNLOADS, TOKEN_LIFETIME_DAYS } from "./tokens";
import { legalPath } from "./storefront-paths";
import { ORDERS_EMAIL, SUPPORT_EMAIL } from "./platform-email";

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]!);
}

export function buildDeliveryEmail(product: Product, token: string, shop?: ShopIdentity | null) {
  const url = new URL("/api/download", getEnv().APP_URL);
  url.searchParams.set("token", token);
  if (shop) url.searchParams.set("shop", shop.id);
  const downloadUrl = url.toString();
  const limit = `This link works for ${TOKEN_LIFETIME_DAYS} days and up to ${MAX_DOWNLOADS} downloads. Save your download somewhere safe.`;
  // Only what PodStore's first shop sold arrives without a shop; its policies are at /shop.
  const policies = ([["terms", "Terms of sale"], ["refunds", "Refund policy"], ["privacy", "Privacy policy"], ["support", "Support"]] as const)
    .map(([kind, label]) => ({ label, url: new URL(legalPath(kind), getEnv().APP_URL).toString() }));
  const resourcesHtml = product.templatesUrl ? `<h2 style="font-size:18px">2. Get the editable templates</h2>
<p><a style="color:#2B59FF" href="${escapeHtml(product.templatesUrl)}">Open the template folder</a></p>
<p>Open any template and choose <strong>File &gt; Make a copy</strong> to save it to your own Google Drive.</p>
<p>Start with the &quot;00 Start Here&quot; file, if included.</p>` : "";
  const resourcesText = product.templatesUrl ? `\n\n2. Get the editable templates\nOpen the template folder: ${product.templatesUrl}\nOpen any template and choose File > Make a copy to save it to your own Google Drive.\n\nStart with the "00 Start Here" file, if included.` : "";
  const fileLabel = product.downloadFilename.toLowerCase().endsWith(".pdf") ? "Download the guide (PDF)" : "Download your kit (ZIP)";
  return {
    subject: product.emailSubject,
    html: shop ? shopEmail(shop, {
      title: product.emailSubject, heading: "Thank you. Your download is ready.", preheader: `${product.shortName} from ${shop.name}`,
      body: `<p style="margin:0 0 20px">Thanks for buying <strong>${escapeHtml(product.shortName)}</strong>.</p>
${emailButton(fileLabel, downloadUrl, { color: shop.accent })}
<p style="margin:0;font-size:14px;line-height:22px">${limit}</p>
${product.templatesUrl ? `<h2 style="margin:28px 0 8px;font-size:18px;line-height:24px;color:#171717">Your editable templates</h2>
<p style="margin:0 0 16px">Open any template and choose <strong>File &gt; Make a copy</strong> to save it to your own Google Drive. Start with the &quot;00 Start Here&quot; file, if included.</p>
${emailButton("Open the template folder", product.templatesUrl, { size: "small", margin: "0", color: shop.accent })}` : ""}`,
      footer: "Questions or problems? Just reply to this email.",
    }) : `<div style="font-family:system-ui,sans-serif;color:#171717;line-height:1.6;max-width:560px">
<p>Thanks for buying <strong>${escapeHtml(product.shortName)}</strong>.</p>
<h2 style="font-size:18px">1. ${fileLabel}</h2>
<p><a style="color:#2B59FF" href="${escapeHtml(downloadUrl)}">Download ${escapeHtml(product.shortName)}</a></p>
<p>${limit}</p>
${resourcesHtml}
<p>Questions or problems? Just reply to this email.</p>
<p>Frank<br>PodStore</p>
<p style="font-size:13px;color:#737373">${policies.map(({ label, url: page }) => `<a style="color:#737373" href="${escapeHtml(page)}">${label}</a>`).join(" &middot; ")}</p>
</div>`,
    text: `Thanks for buying ${product.shortName}.

1. ${fileLabel}
Download ${product.shortName}: ${downloadUrl}
${limit}${resourcesText}

Questions or problems? Just reply to this email.

${shop?.name || `Frank\nPodStore\n\n${policies.map(({ label, url: page }) => `${label}: ${page}`).join("\n")}`}`,
  };
}

export async function sendDeliveryEmail(input: {
  email: string; sessionId: string; product: Product; token: string; tokenHash: string; shop?: ShopIdentity | null;
}) {
  const env = getEnv();
  const deployment = getDeployment();
  if (!deployment.production && !emailAllowed(input.email, deployment.emailAllowlist)) {
    // Fail closed: the order stays pending. Never log the address itself.
    console.warn("Non-production email blocked: recipient is not on EMAIL_ALLOWLIST", { sessionId: input.sessionId });
    throw new Error("Recipient is not allowed outside production");
  }
  const { shop } = input;
  const message = buildDeliveryEmail(input.product, input.token, shop);
  const resend = new Resend(env.RESEND_API_KEY);
  const { data, error } = await resend.emails.send({
    from: `${shop ? senderName(shop.name) : "PodStore"} <${ORDERS_EMAIL}>`,
    replyTo: shop?.supportEmail || SUPPORT_EMAIL,
    to: input.email,
    ...message,
    subject: deployment.production ? message.subject : `[${deployment.env === "preview" ? "Preview" : "Dev"}] ${message.subject}`,
  }, {
    idempotencyKey: `delivery-${input.sessionId}-${input.tokenHash.slice(0, 16)}`,
    signal: AbortSignal.timeout(15_000),
  });
  // Never propagate provider error payloads: they may include message contents.
  if (error || !data) throw new Error("Delivery email was not accepted by Resend");
}
