// A button every inbox draws. The colour and padding sit on a table cell (with bgcolor, for Outlook,
// which ignores padding and backgrounds on links), so the button never collapses to white text on a thin
// strip, and dark modes that recolour links still keep a solid, readable button.

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function emailButton(label: string, href: string, { size = "large", margin = "8px 0 20px" }: { size?: "small" | "large"; margin?: string } = {}) {
  const pad = size === "small" ? "10px 18px" : "14px 26px";
  const font = size === "small" ? 14 : 16;
  return `<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="border-collapse:separate;margin:${margin}"><tr>`
    + `<td align="center" bgcolor="#111111" style="background-color:#111111;border-radius:8px">`
    + `<a href="${escape(href)}" target="_blank" style="display:inline-block;padding:${pad};border:1px solid #111111;border-radius:8px;background-color:#111111;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:${font}px;font-weight:700;line-height:1.2;text-decoration:none">${escape(label)}</a>`
    + `</td></tr></table>`;
}
