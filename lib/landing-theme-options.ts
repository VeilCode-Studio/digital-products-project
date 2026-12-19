// The public landing page's looks, chosen in Platform controls. Shared by the server and the admin picker.
export const LANDING_THEMES = {
  classic: { label: "Classic", description: "Full-screen video hero and large headlines on deep navy. The original look." },
  dark: { label: "Studio Dark", description: "Product dashboard hero, titles beside bordered cards, violet-blue glow on near-black." },
  light: { label: "Studio Light", description: "The same studio layout on white and soft grey, with blue accents. Bright and clean." },
} as const;
export type LandingTheme = keyof typeof LANDING_THEMES;
export const isLandingTheme = (value: unknown): value is LandingTheme =>
  typeof value === "string" && Object.hasOwn(LANDING_THEMES, value);
