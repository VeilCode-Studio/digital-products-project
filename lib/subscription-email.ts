import { emailButton } from "./email-button";
import { SERIF_FONTS } from "./store-site";
import type { ShopIdentity } from "./shop-identity";

// "Confirm your subscription", in the shop's own name, icon and colour. Built from tables with every
// style inline, which is what Outlook and Gmail draw reliably, and readable with pictures turned off.

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const SERIF = "Georgia,'Times New Roman',serif";

/** A web address as people say it: no https:// and no trailing slash. */
export const plainAddress = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

export function buildConfirmEmail(shop: ShopIdentity, email: string, confirmUrl: string, lifetimeDays: number) {
  const name = escape(shop.name);
  const heading = shop.look && SERIF_FONTS.includes(shop.look.font) ? SERIF : SANS;
  // A shop without its own domain has a long technical address, so the link reads "Visit the shop".
  const ownDomain = !!shop.url && new URL(shop.url).pathname === "/";
  const address = shop.url ? (ownDomain ? plainAddress(shop.url) : "Visit the shop") : null;
  const link = (label: string, style: string) => shop.url ? `<a href="${escape(shop.url)}" target="_blank" style="${style}">${label}</a>` : label;
  const row = (label: string, value: string, last = false) =>
    `<tr><td style="padding:12px 16px 12px 0;${last ? "" : "border-bottom:1px solid #ebebeb;"}font-family:${SANS};font-size:14px;line-height:20px;color:#6b6b6b;white-space:nowrap;vertical-align:top">${label}</td>`
    + `<td style="padding:12px 0;${last ? "" : "border-bottom:1px solid #ebebeb;"}font-family:${SANS};font-size:14px;line-height:20px;color:#171717;text-align:right;word-break:break-word">${value}</td></tr>`;
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>Confirm your subscription to ${name}</title></head>
<body style="margin:0;padding:0;background-color:#f5f5f4">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">One tap and you'll hear from ${name} about new products and offers.</div>
<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" bgcolor="#f5f5f4" style="background-color:#f5f5f4"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="max-width:520px">
<tr><td align="center" style="padding:0 0 24px">
${shop.icon ? link(`<img src="${escape(shop.icon)}" width="56" height="56" alt="" style="display:block;width:56px;height:56px;border:0;border-radius:14px;margin:0 auto 12px">`, "text-decoration:none") : ""}
${link(name, `font-family:${heading};font-size:20px;line-height:26px;font-weight:700;color:#171717;text-decoration:none`)}
</td></tr>
<tr><td bgcolor="#ffffff" style="background-color:#ffffff;border:1px solid #e7e5e4;border-radius:16px;padding:36px 28px">
<h1 style="margin:0 0 12px;font-family:${heading};font-size:26px;line-height:32px;font-weight:700;color:#171717;text-align:center">Confirm your subscription</h1>
<p style="margin:0 0 24px;font-family:${SANS};font-size:16px;line-height:25px;color:#404040;text-align:center">You asked to hear from <strong>${name}</strong> about new products and offers. Confirm it's you and you're on the list.</p>
${emailButton("Yes, subscribe me", confirmUrl, { margin: "0 auto 28px", color: shop.accent })}
<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="border-top:1px solid #ebebeb">
${row("Shop", `<strong>${name}</strong>`)}
${address ? row("Website", link(escape(address), "color:#171717;text-decoration:underline")) : ""}
${row("Signed up with", escape(email), true)}
</table>
</td></tr>
<tr><td align="center" style="padding:24px 12px 0;font-family:${SANS};font-size:13px;line-height:20px;color:#6b6b6b;text-align:center">
This link works for ${lifetimeDays} days. Didn't sign up? Ignore this email and you won't hear from ${name}.${shop.supportEmail ? "<br>Questions? Just reply." : ""}
</td></tr>
</table>
</td></tr></table>
</body></html>`;
  const text = `Confirm your subscription to ${shop.name}

You asked to hear from ${shop.name} about new products and offers. Confirm it's you and you're on the list.

Confirm here: ${confirmUrl}

Shop: ${shop.name}${shop.url ? `\nWebsite: ${shop.url}` : ""}
Signed up with: ${email}

This link works for ${lifetimeDays} days. Didn't sign up? Ignore this email and you won't hear from ${shop.name}.${shop.supportEmail ? "\nQuestions? Just reply." : ""}

${shop.name}`;
  return { subject: `Confirm your subscription to ${shop.name}`, html, text };
}
