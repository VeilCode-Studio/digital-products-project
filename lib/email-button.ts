// A button every inbox draws. The colour and padding sit on a table cell (with bgcolor, for Outlook,
// which ignores padding and backgrounds on links), so the button never collapses to white text on a thin
// strip, and dark modes that recolour links still keep a solid, readable button.

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** How bright a colour is, 0 (black) to 1 (white). */
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** The button's colour and the text that reads on it. Black for a colour too pale to stand out on white. */
function buttonColors(color: string) {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return ["#111111", "#ffffff"];
  const light = luminance(color);
  return light > 0.7 ? ["#111111", "#ffffff"] : [color, light > 0.18 ? "#111111" : "#ffffff"];
}

export function emailButton(label: string, href: string, { size = "large", margin = "8px 0 20px", color = "#111111" }: { size?: "small" | "large"; margin?: string; color?: string } = {}) {
  const [fill, ink] = buttonColors(color);
  const pad = size === "small" ? "10px 18px" : "14px 26px";
  const font = size === "small" ? 14 : 16;
  return `<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="border-collapse:separate;margin:${margin}"><tr>`
    + `<td align="center" bgcolor="${fill}" style="background-color:${fill};border-radius:8px">`
    + `<a href="${escape(href)}" target="_blank" style="display:inline-block;padding:${pad};border:1px solid ${fill};border-radius:8px;background-color:${fill};color:${ink};font-family:Arial,Helvetica,sans-serif;font-size:${font}px;font-weight:700;line-height:1.2;text-decoration:none">${escape(label)}</a>`
    + `</td></tr></table>`;
}
