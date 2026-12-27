import { Bricolage_Grotesque, Cormorant_Garamond, DM_Sans, DM_Serif_Display, Fraunces, Inter, Lora, Manrope, Outfit, Playfair_Display, Plus_Jakarta_Sans, Space_Grotesk, Syne } from "next/font/google";

// Every theme font is declared as a CSS variable (see lib/store-themes.ts). Browsers only download
// the faces a page actually uses, so preloading is off to avoid fetching fonts other themes need.
// next/font needs literal options in each call: shared objects or spreads fail to compile.
const inter = Inter({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-inter" });
const space = Space_Grotesk({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-space" });
const fraunces = Fraunces({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-fraunces", axes: ["SOFT", "opsz"] });
const bricolage = Bricolage_Grotesque({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-bricolage" });
const manrope = Manrope({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-manrope" });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-jakarta" });

const playfair = Playfair_Display({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-playfair" });
const cormorant = Cormorant_Garamond({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-cormorant", weight: ["500", "600", "700"] });
const dmserif = DM_Serif_Display({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-dmserif", weight: "400" });
const syne = Syne({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-syne" });
const outfit = Outfit({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-outfit" });
const dmsans = DM_Sans({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-dmsans" });
const lora = Lora({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-lora" });

// Real italics of the serif fonts, for words an owner sets in italic (siteVariables' --site-font-italic).
// Kept as their own families so text that was already slanted by a theme looks the same as before.
const playfairItalic = Playfair_Display({ subsets: ["latin"], style: "italic", display: "swap", preload: false, variable: "--font-playfair-italic" });
const frauncesItalic = Fraunces({ subsets: ["latin"], style: "italic", display: "swap", preload: false, variable: "--font-fraunces-italic" });
const cormorantItalic = Cormorant_Garamond({ subsets: ["latin"], style: "italic", display: "swap", preload: false, variable: "--font-cormorant-italic", weight: ["500", "600", "700"] });
const dmserifItalic = DM_Serif_Display({ subsets: ["latin"], style: "italic", display: "swap", preload: false, variable: "--font-dmserif-italic", weight: "400" });
const loraItalic = Lora({ subsets: ["latin"], style: "italic", display: "swap", preload: false, variable: "--font-lora-italic" });

export const storeFontVariables = [inter, space, fraunces, bricolage, manrope, jakarta, playfair, cormorant, dmserif, syne, outfit, dmsans, lora, playfairItalic, frauncesItalic, cormorantItalic, dmserifItalic, loraItalic].map((font) => font.variable).join(" ");
