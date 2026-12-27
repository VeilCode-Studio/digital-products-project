const COLOR_WORDS: Record<string, string> = {
  black: "#111111", white: "#f7f7f7", grey: "#9a9a9a", gray: "#9a9a9a", silver: "#c9ccd1", red: "#d93a3a",
  pink: "#f4a7c0", rose: "#e8a2a8", blue: "#3466d6", navy: "#1d2a4d", green: "#3e9a5a", sage: "#a3b18a",
  yellow: "#f3cf3a", orange: "#f08a2c", purple: "#7e57c2", lilac: "#c6b2e3", beige: "#dccbb0", cream: "#f3ead7",
  brown: "#7a5134", gold: "#d4af37", nude: "#e3bfa3", teal: "#2a9d8f", mint: "#a8e6cf",
};
/** A swatch colour for a colour name, or null when the name isn't one we know. */
export function swatch(value: string) {
  const words = value.toLowerCase().split(/[\s/-]+/);
  for (const word of words.reverse()) if (COLOR_WORDS[word]) return COLOR_WORDS[word];
  return null;
}
