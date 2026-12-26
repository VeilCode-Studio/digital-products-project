import { SERIF_FONTS } from "./store-site";
import type { ShopIdentity } from "./shop-identity";

// The frame every email from a shop shares: its icon and name on top, the message on a white card, small
// print below. Built from tables with every style inline, which is what Outlook and Gmail draw reliably,
// and readable with pictures turned off.

export const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const EMAIL_SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const SERIF = "Georgia,'Times New Roman',serif";

/** A link to the shop, or just the label while the shop has no page. */
export const shopLink = (shop: ShopIdentity, label: string, style: string) =>
  shop.url ? `<a href="${escapeHtml(shop.url)}" target="_blank" style="${style}">${label}</a>` : label;

/** `body` and `footer` are HTML; everything else is plain text. */
export function shopEmail(shop: ShopIdentity, { title, heading, preheader, body, footer, align = "left", whole = false }: {
  title: string; heading: string; preheader: string; body: string; footer: string; align?: "left" | "center";
  /** The shop's name and the small print sit on the card too, with a line above the small print. */
  whole?: boolean;
}) {
  const name = escapeHtml(shop.name);
  const font = shop.look && SERIF_FONTS.includes(shop.look.font) ? SERIF : EMAIL_SANS;
  const card = "background-color:#ffffff;border:1px solid #e7e5e4;border-radius:16px";
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background-color:#f5f5f4">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" bgcolor="#f5f5f4" style="background-color:#f5f5f4"><tr><td align="center" style="padding:${whole ? "16px 14px" : "32px 16px"}">
<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"${whole ? ` bgcolor="#ffffff"` : ""} style="max-width:520px${whole ? `;border-collapse:separate;${card}` : ""}">
<tr><td align="center" style="padding:${whole ? "20px 26px 8px" : "0 0 24px"}">
${shop.icon ? shopLink(shop, `<img src="${escapeHtml(shop.icon)}" width="56" height="56" alt="" style="display:block;width:56px;height:56px;border:0;border-radius:14px;margin:0 auto 12px">`, "text-decoration:none") : ""}
${shopLink(shop, `<span style="font-family:${font};font-size:20px;line-height:26px;font-weight:700;color:#171717">${name}</span>`, "text-decoration:none")}
</td></tr>
<tr><td bgcolor="#ffffff" style="${whole ? "padding:24px 26px 12px" : `${card};padding:36px 28px`};font-family:${EMAIL_SANS};font-size:16px;line-height:25px;color:#404040;text-align:${align}">
<h1 style="margin:0 0 12px;font-family:${font};font-size:26px;line-height:32px;font-weight:700;color:#171717;text-align:${align}">${escapeHtml(heading)}</h1>
${body}
</td></tr>
<tr><td align="center" style="padding:${whole ? "0 26px 24px" : "24px 12px 0"};font-family:${EMAIL_SANS};font-size:13px;line-height:20px;color:#6b6b6b;text-align:center">
${whole ? `<div style="border-top:1px solid #e7e5e4;font-size:0;line-height:0;height:20px">&nbsp;</div>` : ""}${footer}
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}
