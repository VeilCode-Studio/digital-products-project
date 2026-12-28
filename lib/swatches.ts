const COLOR_WORDS: Record<string, string> = {
  black: "#111111", white: "#f7f7f7", grey: "#9a9a9a", gray: "#9a9a9a", silver: "#c9ccd1", red: "#d93a3a",
  pink: "#f4a7c0", rose: "#e8a2a8", blue: "#3466d6", navy: "#1d2a4d", green: "#3e9a5a", sage: "#a3b18a",
  yellow: "#f3cf3a", orange: "#f08a2c", purple: "#7e57c2", lilac: "#c6b2e3", beige: "#dccbb0", cream: "#f3ead7",
  brown: "#7a5134", gold: "#d4af37", nude: "#e3bfa3", teal: "#2a9d8f", mint: "#a8e6cf",
};
/** Shades that decide the colour wherever they sit in a name: "Navy Blue" is navy, not blue. */
const SHADES: Record<string, string> = { navy: COLOR_WORDS.navy, wine: "#722f3a", sky: "#8cc4ec" };
const LIGHTER = new Set(["light", "pale"]), DARKER = new Set(["dark", "deep"]);

/** Moves a colour towards white (255) or black (0). */
const mix = (hex: string, towards: number, amount: number) => `#${[1, 3, 5].map((at) => {
  const part = parseInt(hex.slice(at, at + 2), 16);
  return Math.round(part + (towards - part) * amount).toString(16).padStart(2, "0");
}).join("")}`;

/** A swatch colour for a colour name, or null when the name isn't one we know. */
export function swatch(value: string) {
  const words = value.toLowerCase().split(/[\s/-]+/);
  const shade = words.find((word) => Object.hasOwn(SHADES, word)), base = words.findLast((word) => Object.hasOwn(COLOR_WORDS, word));
  if (!base && !shade) return null;
  const color = shade ? SHADES[shade] : COLOR_WORDS[base!];
  if (words.some((word) => LIGHTER.has(word))) return mix(color, 255, 0.5);
  if (words.some((word) => DARKER.has(word))) return mix(color, 0, 0.45);
  return color;
}
