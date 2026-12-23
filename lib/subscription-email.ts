import { emailButton } from "./email-button";
import { EMAIL_SANS, escapeHtml as escape, shopEmail, shopLink } from "./shop-email";
import type { ShopIdentity } from "./shop-identity";

// "Confirm your subscription", in the shop's own name, icon and colour.

/** A web address as people say it: no https:// and no trailing slash. */
export const plainAddress = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

export function buildConfirmEmail(shop: ShopIdentity, email: string, confirmUrl: string, lifetimeDays: number) {
  const name = escape(shop.name);
  const subject = `Confirm your subscription to ${shop.name}`;
  // A shop without its own domain has a long technical address, so the link reads "Visit the shop".
  const ownDomain = !!shop.url && new URL(shop.url).pathname === "/";
  const address = shop.url ? (ownDomain ? plainAddress(shop.url) : "Visit the shop") : null;
  const row = (label: string, value: string, last = false) => {
    const cell = `${last ? "" : "border-bottom:1px solid #ebebeb;"}font-family:${EMAIL_SANS};font-size:14px;line-height:20px`;
    return `<tr><td style="padding:12px 16px 12px 0;${cell};color:#6b6b6b;white-space:nowrap;vertical-align:top;text-align:left">${label}</td>`
      + `<td style="padding:12px 0;${cell};color:#171717;text-align:right;word-break:break-word">${value}</td></tr>`;
  };
  const html = shopEmail(shop, {
    title: subject, heading: "Confirm your subscription", align: "center",
    preheader: `One tap and you'll hear from ${shop.name} about new products and offers.`,
    body: `<p style="margin:0 0 24px">You asked to hear from <strong>${name}</strong> about new products and offers. Confirm it's you and you're on the list.</p>
${emailButton("Yes, subscribe me", confirmUrl, { margin: "0 auto 28px", color: shop.accent })}
<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="border-top:1px solid #ebebeb">
${row("Shop", `<strong>${name}</strong>`)}
${address ? row("Website", shopLink(shop, escape(address), "color:#171717;text-decoration:underline")) : ""}
${row("Signed up with", escape(email), true)}
</table>`,
    footer: `This link works for ${lifetimeDays} days. Didn't sign up? Ignore this email and you won't hear from ${name}.${shop.supportEmail ? "<br>Questions? Just reply." : ""}`,
  });
  const text = `${subject}

You asked to hear from ${shop.name} about new products and offers. Confirm it's you and you're on the list.

Confirm here: ${confirmUrl}

Shop: ${shop.name}${shop.url ? `\nWebsite: ${shop.url}` : ""}
Signed up with: ${email}

This link works for ${lifetimeDays} days. Didn't sign up? Ignore this email and you won't hear from ${shop.name}.${shop.supportEmail ? "\nQuestions? Just reply." : ""}

${shop.name}`;
  return { subject, html, text };
}
