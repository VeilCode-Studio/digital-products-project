import {
  siteSlug,
  type SiteLook,
  type SitePage,
  type SiteSection,
  type StoreSite,
} from "./store-site";
import { pageText } from "./page-sections";

// Ready-made storefront designs. Each one is a complete, tested starting point: a look that passes
// the contrast rules, homepage blocks in a proven order, starter pages and plain-language tips for
// that kind of shop. Applying one changes how the store looks and reads; it never touches products,
// collections or pages the owner already has.

export const TEMPLATE_KINDS = [
  ["beauty", "Beauty & cosmetics"],
  ["skincare", "Skincare"],
  ["home", "Home & furniture"],
  ["fashion", "Fashion"],
  ["jewelry", "Jewelry & accessories"],
  ["food", "Food & drink"],
  ["wellness", "Wellness & candles"],
  ["digital", "Digital products"],
  ["tech", "Tech & gadgets"],
] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number][0];

type Block = Pick<SiteSection, "type" | "title" | "text"> & { enabled?: boolean };
export type SiteTemplate = {
  id: string;
  name: string;
  kinds: TemplateKind[];
  summary: string;
  look: SiteLook;
  announcement: string;
  sections: Block[];
  pages: Pick<SitePage, "title" | "body">[];
  /** Collection names that suit this kind of shop, offered as one-tap suggestions. */
  collections: string[];
  /** Advice shown in the builder, phrased for someone who has never built a shop. */
  tips: { photos: string; words: string; products: string };
};

const about = (lines: string[]) => lines.join("\n\n");

export const SITE_TEMPLATES: SiteTemplate[] = [
  {
    id: "hearth",
    name: "Hearth",
    kinds: ["home"],
    summary: "Warm and grounded. Big room photos, a serif headline and deep forest green.",
    look: {
      background: "#f4f4ef",
      surface: "#e4e7dc",
      text: "#1f2a22",
      muted: "#4c574e",
      accent: "#2f5d46",
      font: "fraunces",
      bodyFont: "manrope",
      radius: 6,
      layout: "editorial",
      columns: 3,
      imageRatio: "square",
      header: "bar",
      hero: "full",
      footer: "#1f2a22",
      headingCase: "normal",
      headerLayout: "centered",
      footerLayout: "statement",
    },
    announcement: "Free delivery and 100-night returns on every piece",
    sections: [
      { type: "hero", title: "Rooms that feel like home", text: "" },
      { type: "collections", title: "Shop by room", text: "" },
      { type: "products", title: "Best sellers", text: "Our most-loved pieces, made to be lived with." },
      { type: "banner", title: "Try it at home for 100 nights", text: "Free delivery to the room of your choice, and free collection if it's not right." },
      { type: "story", title: "Built slowly, made to stay", text: "" },
      { type: "values", title: "Why {name}", text: "Solid wood frames\nFree delivery\n100-night trial\n5-year guarantee" },
      { type: "newsletter", title: "Rooms worth coming home to", text: "New pieces, styling ideas and the occasional sale. No spam." },
    ],
    pages: [
      {
        title: "About us",
        body: about([
          "{name} makes solid, comfortable furniture for rooms you actually live in.",
          "## Materials",
          "Describe the woods, fabrics and finishes you use and where they come from.",
          "## How we make it",
          "Tell people who builds your pieces and how long each one takes.",
        ]),
      },
      {
        title: "Delivery and returns",
        body: about([
          "## Delivery",
          "- Delivery times for in-stock and made-to-order pieces\n- How large items reach the room\n- What happens if something arrives damaged",
          "## Returns",
          "Explain your trial period and how collection works.",
        ]),
      },
      {
        title: "Care guide",
        body: about([
          "## Wood",
          "Dust with a soft dry cloth. Keep out of strong sunlight.",
          "## Leather and fabric",
          "Vacuum gently, treat spills straight away and keep away from radiators.",
        ]),
      },
    ],
    collections: ["Living room", "Bedroom", "Dining", "Lighting", "Decor", "Outdoor"],
    tips: {
      photos: "Mix photos of each piece in a real room with one on a plain background. Customers want to picture it at home.",
      words: "Give dimensions, materials and delivery times. Big purchases need details before people buy.",
      products: "Use options for sizes, colours and sets so each piece stays on one page.",
    },
  },
  {
    id: "glow",
    name: "Glow",
    kinds: ["beauty", "skincare"],
    summary: "Soft and natural. Blush tones, a framed hero photo and rounded, friendly shapes.",
    look: {
      background: "#fbf7f5",
      surface: "#f3e7e2",
      text: "#2b1f1d",
      muted: "#64504b",
      accent: "#9c3f53",
      font: "jakarta",
      bodyFont: "jakarta",
      radius: 18,
      layout: "editorial",
      columns: 3,
      imageRatio: "portrait",
      header: "floating",
      hero: "framed",
      footer: "#3a2a2c",
      headingCase: "normal",
      headerLayout: "minimal",
      footerLayout: "centered",
    },
    announcement: "Free shipping on orders over $50",
    sections: [
      { type: "hero", title: "Skin that feels like you again", text: "" },
      { type: "products", title: "Bestsellers", text: "The products our customers reach for every day." },
      { type: "collections", title: "Shop your routine", text: "" },
      { type: "values", title: "What goes in, and what doesn't", text: "Short ingredient lists\nFragrance-free options\nNever tested on animals\nRecyclable glass" },
      { type: "banner", title: "Your evening ritual, sorted", text: "Pair the face oil with the gua sha set for a five-minute wind-down." },
      { type: "story", title: "Small batches, simple formulas", text: "" },
      { type: "newsletter", title: "Join the glow list", text: "Skin tips, new launches and members-only offers." },
    ],
    pages: [
      {
        title: "About us",
        body: about([
          "{name} makes gentle, plant-powered skincare for every day.",
          "## Our ingredients",
          "List what you use, where it comes from and what you never put in.",
          "## Made in small batches",
          "Tell visitors who makes your products and how.",
        ]),
      },
      {
        title: "Shipping and returns",
        body: about([
          "## Shipping",
          "Say how long orders take to arrive and when shipping is free.",
          "## Returns",
          "Explain how customers can return a product that doesn't suit their skin.",
        ]),
      },
      {
        title: "FAQ",
        body: about([
          "## Are your products tested on animals?",
          "Say here which certifications you hold, if any.",
          "## How should I store my products?",
          "Somewhere cool and out of direct sunlight.",
        ]),
      },
    ],
    collections: ["Serums & oils", "Moisturisers", "Masks", "Tools & makeup", "Gift sets"],
    tips: {
      photos: "Shoot products in soft daylight on a calm backdrop, and add one photo of the texture on skin.",
      words: "Name the main benefit in each tagline, like \"for dry skin\". Only make claims you can back up.",
      products: "Use options for sizes and shades so each product stays on one page.",
    },
  },
  {
    id: "maison",
    name: "Maison",
    kinds: ["fashion"],
    summary: "Clean and editorial. Black and white, uppercase headings and tall photos that let the clothes lead.",
    look: {
      background: "#ffffff",
      surface: "#f2f2f0",
      text: "#111111",
      muted: "#555555",
      accent: "#111111",
      font: "space",
      bodyFont: "inter",
      radius: 0,
      layout: "gallery",
      columns: 3,
      imageRatio: "portrait",
      header: "bar",
      hero: "full",
      footer: "#111111",
      headingCase: "upper",
      headerLayout: "left",
      footerLayout: "statement",
    },
    announcement: "Free shipping over $100 · Free returns",
    sections: [
      { type: "hero", title: "Wear it often. Keep it long.", text: "" },
      { type: "products", title: "New in", text: "" },
      { type: "collections", title: "Shop by category", text: "" },
      { type: "banner", title: "The new season edit", text: "Easy layers and everyday denim, made to be worn together." },
      { type: "story", title: "Fewer, better clothes", text: "" },
      { type: "values", title: "", text: "Organic cotton\nFree returns\nMade in small runs\nDesigned to last" },
      { type: "newsletter", title: "Join the list", text: "Early access to new drops and private sales." },
    ],
    pages: [
      {
        title: "About us",
        body: about([
          "{name} designs considered everyday clothing, made to be worn often.",
          "## Materials",
          "Describe your fabrics and where they come from.",
          "## Who makes our clothes",
          "Tell customers about the people and places behind each piece.",
        ]),
      },
      {
        title: "Size guide",
        body: about([
          "## How to measure",
          "Explain how to measure chest, waist and hips.",
          "## Size chart",
          "Add your measurements for each size here.",
        ]),
      },
      {
        title: "Shipping and returns",
        body: about([
          "## Shipping",
          "Say how long orders take and when shipping is free.",
          "## Returns",
          "Explain your returns window and condition rules.",
        ]),
      },
    ],
    collections: ["Knitwear", "Outerwear", "Denim", "Essentials", "Accessories", "Sale"],
    tips: {
      photos: "Use tall photos: one on a model and one flat or on a hanger for each piece.",
      words: "Describe fit and fabric plainly. Shoppers buy clothes they can picture wearing.",
      products: "Add sizes as options and say how each piece fits.",
    },
  },
  {
    id: "bloom",
    name: "Bloom",
    kinds: ["beauty", "skincare"],
    summary: "Playful and bright. A floating menu, a big framed photo and bold colour blocks.",
    look: {
      background: "#f1efeb",
      surface: "#c9d6ee",
      text: "#1f2d27",
      muted: "#47534d",
      accent: "#b8441c",
      font: "jakarta",
      bodyFont: "jakarta",
      radius: 16,
      layout: "editorial",
      columns: 4,
      imageRatio: "portrait",
      header: "floating",
      hero: "framed",
      footer: "#2e5244",
      headingCase: "lower",
    },
    announcement: "Free shipping on orders over $50",
    sections: [
      { type: "hero", title: "shine on", text: "" },
      { type: "products", title: "best sellers", text: "" },
      { type: "values", title: "made kind", text: "Cruelty free\nVegan formulas\nDermatologist tested\nRecyclable packaging" },
      { type: "collections", title: "shop by need", text: "" },
      { type: "quote", title: "My skin has never felt this soft. I've stopped looking for anything else.", text: "A happy customer" },
      { type: "banner", title: "new: the glow edit", text: "Our newest formulas for brighter, happier skin." },
      { type: "newsletter", title: "join the glow list", text: "Be the first to hear about new launches and offers." },
      { type: "story", title: "behind {name}", text: "" },
    ],
    pages: [
      {
        title: "About us",
        body: about([
          "We started {name} because we wanted simple products that make people feel good in their own skin.",
          "## What we believe",
          "- Fewer, better ingredients\n- Honest labels\n- Kindness to animals and the planet",
          "## Made with care",
          "Tell visitors who makes your products, where, and why it matters to you.",
        ]),
      },
      {
        title: "FAQ",
        body: about([
          "## How should I store my products?",
          "Keep them somewhere cool and out of direct sunlight.",
          "## Are your products tested on animals?",
          "Never. Say here which certifications you hold, if any.",
        ]),
      },
    ],
    collections: ["Face care", "Body care", "Hair care", "Best sellers", "New arrivals", "Gift sets"],
    tips: {
      photos: "Shoot every product on the same plain coloured backdrop in soft daylight. Matching backgrounds make your shop look like one brand.",
      words: "Short, friendly lines work best. Lowercase headings are part of this look.",
      products: "Name the main benefit in each product's tagline, like \"for dry skin\" or \"overnight repair\".",
    },
  },
  {
    id: "clinic",
    name: "Clinic",
    kinds: ["skincare", "beauty", "wellness"],
    summary: "Clean and clinical. Lots of white space, crisp type and clear promises.",
    look: {
      background: "#fbfcfd",
      surface: "#e9eff3",
      text: "#14212b",
      muted: "#4c5b66",
      accent: "#1d5a78",
      font: "manrope",
      bodyFont: "inter",
      radius: 4,
      layout: "gallery",
      columns: 4,
      imageRatio: "square",
      header: "bar",
      hero: "split",
      footer: null,
      headingCase: "normal",
    },
    announcement: "Complimentary samples with every order",
    sections: [
      { type: "hero", title: "Skincare that does what it says.", text: "" },
      { type: "values", title: "Our standards", text: "Clinically tested\nFragrance free\nSafe for sensitive skin\nMade in small batches" },
      { type: "products", title: "The essentials", text: "Start with a routine of three." },
      { type: "collections", title: "Shop by concern", text: "" },
      { type: "banner", title: "Not sure where to start?", text: "Our routine set has everything you need for the first month." },
      { type: "story", title: "Our approach", text: "" },
    ],
    pages: [
      {
        title: "Our approach",
        body: about([
          "{name} makes effective skincare with ingredients you can pronounce.",
          "## How we test",
          "Explain how each formula is tested and by whom.",
          "## Ingredients we never use",
          "- Added fragrance\n- Drying alcohols\n- Harsh sulfates",
        ]),
      },
      {
        title: "FAQ",
        body: about([
          "## Which products suit sensitive skin?",
          "Every product is suitable unless the label says otherwise.",
          "## How long until I see results?",
          "Most people notice a difference within four weeks.",
        ]),
      },
    ],
    collections: ["Cleansers", "Serums", "Moisturisers", "Sun care", "Routine sets"],
    tips: {
      photos: "Use a white or pale grey background and photograph the front label straight on. Clinical looks need sharp, bright photos.",
      words: "Be precise. Say what each product does and who it is for, without exaggeration.",
      products: "List key ingredients and how to use each product in its description.",
    },
  },
  {
    id: "atelier",
    name: "Atelier",
    kinds: ["home", "fashion"],
    summary: "Calm and architectural. Wide photos, sharp corners and an editorial serif.",
    look: {
      background: "#ecebe7",
      surface: "#dcdad3",
      text: "#1e1f1d",
      muted: "#4d4f4a",
      accent: "#4b5a3c",
      font: "fraunces",
      bodyFont: "manrope",
      radius: 0,
      layout: "gallery",
      columns: 3,
      imageRatio: "landscape",
      header: "bar",
      hero: "full",
      footer: "#22231f",
      headingCase: "normal",
    },
    announcement: "Free delivery and returns on all furniture",
    sections: [
      { type: "hero", title: "Made to be lived with.", text: "" },
      { type: "collections", title: "Shop by room", text: "" },
      { type: "products", title: "New this season", text: "" },
      { type: "values", title: "Why {name}", text: "Solid materials\nMade to order\nFree delivery\n10-year guarantee" },
      { type: "banner", title: "See it in your space", text: "Every piece comes with exact dimensions and material samples on request." },
      { type: "quote", title: "The quality is obvious the moment you sit down. It feels like it will last forever.", text: "A happy customer" },
      { type: "story", title: "The workshop", text: "" },
    ],
    pages: [
      {
        title: "About us",
        body: about([
          "{name} designs furniture and objects to keep for a lifetime.",
          "## Materials",
          "Describe the woods, fabrics and finishes you use and where they come from.",
          "## Delivery",
          "- Delivery times for in-stock and made-to-order pieces\n- How large items are delivered\n- What happens if something arrives damaged",
        ]),
      },
      {
        title: "Care guide",
        body: about([
          "## Wood",
          "Dust with a soft dry cloth. Keep out of strong sunlight.",
          "## Fabric",
          "Vacuum gently and treat spills straight away.",
        ]),
      },
    ],
    collections: ["Living room", "Bedroom", "Dining", "Lighting", "Decor", "Outdoor"],
    tips: {
      photos: "Show every piece in a real room and on a plain wall. Wide landscape photos suit this design.",
      words: "Give dimensions, materials and delivery times. Big purchases need details before people buy.",
      products: "Use options for sizes, colours and finishes so each product stays on one page.",
    },
  },
  {
    id: "thread",
    name: "Thread",
    kinds: ["fashion", "jewelry"],
    summary: "Bold and confident. Big photos, uppercase type and a single strong colour.",
    look: {
      background: "#ffffff",
      surface: "#f0f0ee",
      text: "#0e0e0e",
      muted: "#4f4f4f",
      accent: "#d7261e",
      font: "space",
      bodyFont: "inter",
      radius: 0,
      layout: "studio",
      columns: 4,
      imageRatio: "portrait",
      header: "bar",
      hero: "full",
      footer: "#0e0e0e",
      headingCase: "upper",
    },
    announcement: "Free returns within 30 days",
    sections: [
      { type: "hero", title: "The new season", text: "" },
      { type: "products", title: "Just landed", text: "" },
      { type: "collections", title: "Shop the edit", text: "" },
      { type: "banner", title: "Last chance", text: "Final pieces from last season, while sizes last." },
      { type: "values", title: "The details", text: "Free returns\nResponsibly made\nSecure checkout\nShips in 2 days" },
      { type: "story", title: "About {name}", text: "" },
    ],
    pages: [
      {
        title: "About us",
        body: about([
          "{name} makes clothes for everyday life, designed to be worn for years.",
          "## How we make it",
          "Say where your clothes are made and what they are made from.",
        ]),
      },
      {
        title: "Size guide",
        body: about([
          "## How to measure",
          "- Chest: around the fullest part\n- Waist: around your natural waist\n- Hips: around the fullest part",
          "## Between sizes?",
          "Tell shoppers whether to size up or down for your fit.",
        ]),
      },
    ],
    collections: ["New in", "Women", "Men", "Accessories", "Basics", "Sale"],
    tips: {
      photos: "Use tall portrait photos with the same crop and background. Add a second photo so shoppers see the item from another angle on hover.",
      words: "Keep headings short. Two or three words in capitals feel strong in this design.",
      products: "Add sizes as options and link your size guide in each description.",
    },
  },
  {
    id: "lustre",
    name: "Lustre",
    kinds: ["jewelry", "beauty"],
    summary: "Dark and luxurious. A deep background makes gold, silver and gems glow.",
    look: {
      background: "#121212",
      surface: "#1e1d1b",
      text: "#f3efe6",
      muted: "#b9b2a4",
      accent: "#d8bd84",
      font: "fraunces",
      bodyFont: "manrope",
      radius: 2,
      layout: "boutique",
      columns: 3,
      imageRatio: "square",
      header: "bar",
      hero: "framed",
      footer: "#0a0a0a",
      headingCase: "normal",
    },
    announcement: "Complimentary gift wrapping on every order",
    sections: [
      { type: "hero", title: "Pieces to keep forever.", text: "" },
      { type: "collections", title: "Collections", text: "" },
      { type: "products", title: "Most loved", text: "" },
      { type: "values", title: "Our promise", text: "Solid gold and sterling silver\nHandmade\nLifetime repairs\nGift wrapped" },
      { type: "quote", title: "I've worn it every day since it arrived. It still looks brand new.", text: "A happy customer" },
      { type: "story", title: "The {name} story", text: "" },
    ],
    pages: [
      {
        title: "About us",
        body: about([
          "Every {name} piece is designed to be worn every day and kept for a lifetime.",
          "## Materials",
          "List your metals, stones and how each piece is made.",
        ]),
      },
      {
        title: "Jewelry care",
        body: about([
          "## Keep it shining",
          "- Take it off before swimming or showering\n- Store each piece separately\n- Polish with a soft cloth",
        ]),
      },
    ],
    collections: ["Rings", "Necklaces", "Earrings", "Bracelets", "Gifts"],
    tips: {
      photos: "Photograph pieces on a dark or stone surface with one soft light. Close-ups show the detail people pay for.",
      words: "Write less, and make every word count. Elegant designs need short, calm sentences.",
      products: "Give metal, size and stone details, and add ring sizes or chain lengths as options.",
    },
  },
  {
    id: "pantry",
    name: "Pantry",
    kinds: ["food"],
    summary: "Warm and generous. Rounded shapes, cheerful colour and room for your story.",
    look: {
      background: "#fbf4d9",
      surface: "#f3e3a8",
      text: "#2b1d12",
      muted: "#5c4733",
      accent: "#c8371d",
      font: "bricolage",
      bodyFont: "jakarta",
      radius: 22,
      layout: "editorial",
      columns: 3,
      imageRatio: "square",
      header: "floating",
      hero: "split",
      footer: "#2b1d12",
      headingCase: "normal",
    },
    announcement: "Fresh batches ship every Monday",
    sections: [
      { type: "hero", title: "Small batch. Big flavour.", text: "" },
      { type: "products", title: "Our favourites", text: "" },
      { type: "values", title: "The good stuff", text: "Real ingredients\nSmall batches\nPlastic-free packaging\nLocal suppliers" },
      { type: "story", title: "From our kitchen", text: "" },
      { type: "collections", title: "Shop the pantry", text: "" },
      { type: "quote", title: "The best I've ever had. I've already ordered for the whole family.", text: "A happy customer" },
      { type: "banner", title: "Gift boxes", text: "A little of everything, beautifully packed." },
    ],
    pages: [
      {
        title: "Our story",
        body: about([
          "{name} began in a home kitchen with one recipe and a lot of tasting.",
          "## Ingredients",
          "Tell people where your ingredients come from.",
          "## Allergens",
          "List the allergens your kitchen handles.",
        ]),
      },
      {
        title: "Delivery",
        body: about([
          "## When will my order arrive?",
          "Say which days you bake or pack, and how long delivery takes.",
          "## How long does it keep?",
          "Give the shelf life and storage advice for each type of product.",
        ]),
      },
    ],
    collections: ["Best sellers", "Sweet", "Savoury", "Drinks", "Gift boxes"],
    tips: {
      photos: "Photograph food close up in natural light, with ingredients around it. Overhead shots work well for square photos.",
      words: "Talk like a person. Tell people how it tastes, and how it's made.",
      products: "Put weight, ingredients, allergens and shelf life in every description.",
    },
  },
  {
    id: "grove",
    name: "Grove",
    kinds: ["wellness", "home"],
    summary: "Soft and natural. Sage tones, gentle corners and a calm rhythm.",
    look: {
      background: "#e8ece3",
      surface: "#d6ddcf",
      text: "#1d2e22",
      muted: "#44564a",
      accent: "#a5502f",
      font: "manrope",
      bodyFont: "manrope",
      radius: 12,
      layout: "boutique",
      columns: 3,
      imageRatio: "portrait",
      header: "floating",
      hero: "framed",
      footer: "#1d2e22",
      headingCase: "lower",
    },
    announcement: "Hand poured in small batches",
    sections: [
      { type: "hero", title: "slow down", text: "" },
      { type: "products", title: "the ritual collection", text: "" },
      { type: "values", title: "rooted in nature", text: "Natural wax\nEssential oils\nReusable jars\nHand poured" },
      { type: "collections", title: "find your calm", text: "" },
      { type: "quote", title: "My evening ritual. The scent fills the whole room.", text: "A happy customer" },
      { type: "story", title: "our story", text: "" },
    ],
    pages: [
      {
        title: "About us",
        body: about([
          "{name} makes small comforts for calmer days.",
          "## How we make it",
          "Describe your process and the natural ingredients you use.",
        ]),
      },
      {
        title: "Care & safety",
        body: about([
          "## Candle care",
          "- Trim the wick before each use\n- Burn for no more than four hours\n- Never leave a lit candle unattended",
        ]),
      },
    ],
    collections: ["Candles", "Bath & body", "Home scents", "Gift sets"],
    tips: {
      photos: "Use soft natural light, linen and plants. Keep the same warm tone in every photo.",
      words: "Describe how things smell and feel. Calm, short sentences suit this design.",
      products: "Give burn time, scent notes and size for every product.",
    },
  },
  {
    id: "canvas",
    name: "Canvas",
    kinds: ["digital"],
    summary: "Sharp and modern. Built to explain what's inside a download and why it helps.",
    look: {
      background: "#f6f6f3",
      surface: "#e6e7e1",
      text: "#121417",
      muted: "#4a4f55",
      accent: "#2445d6",
      font: "space",
      bodyFont: "inter",
      radius: 10,
      layout: "studio",
      columns: 3,
      imageRatio: "landscape",
      header: "bar",
      hero: "split",
      footer: null,
      headingCase: "normal",
    },
    announcement: "Instant download after checkout",
    sections: [
      { type: "hero", title: "Tools that save you hours.", text: "" },
      { type: "values", title: "What you get", text: "Instant download\nLifetime updates\nWorks on any device\nSimple licence" },
      { type: "products", title: "Most popular", text: "" },
      { type: "quote", title: "It paid for itself in the first week.", text: "A happy customer" },
      { type: "collections", title: "Browse by type", text: "" },
      { type: "story", title: "Why I made {name}", text: "" },
    ],
    pages: [
      {
        title: "About",
        body: about([
          "I make {name} resources to help people get more done in less time.",
          "## Who it's for",
          "Describe the people your products help most.",
        ]),
      },
      {
        title: "FAQ",
        body: about([
          "## How do I get my files?",
          "Your download link arrives by email the moment you check out.",
          "## Can I use these for client work?",
          "Explain what your licence allows.",
        ]),
      },
    ],
    collections: ["Templates", "Guides", "Bundles", "Free"],
    tips: {
      photos: "Show what's inside: screenshots or mockups of pages on a laptop or tablet. Wide images suit this design.",
      words: "Lead with the result people get, then explain what's included.",
      products: "List exactly what's in each download, the file types and what software is needed.",
    },
  },
  {
    id: "circuit",
    name: "Circuit",
    kinds: ["tech", "digital"],
    summary: "Dark and precise. A bright accent for gadgets, gear and accessories.",
    look: {
      background: "#101317",
      surface: "#1b2026",
      text: "#f2f4f5",
      muted: "#aab3bb",
      accent: "#c6f05a",
      font: "space",
      bodyFont: "inter",
      radius: 14,
      layout: "gallery",
      columns: 4,
      imageRatio: "square",
      header: "floating",
      hero: "full",
      footer: "#07090b",
      headingCase: "normal",
    },
    announcement: "Free shipping and a 2-year warranty",
    sections: [
      { type: "hero", title: "Built to keep up.", text: "" },
      { type: "products", title: "Best sellers", text: "" },
      { type: "values", title: "Every order includes", text: "2-year warranty\nFree shipping\n30-day returns\nReal human support" },
      { type: "collections", title: "Shop by category", text: "" },
      { type: "banner", title: "Bundle and save", text: "Pair your favourites and get everything you need in one box." },
      { type: "story", title: "Designed by {name}", text: "" },
    ],
    pages: [
      {
        title: "About us",
        body: about([
          "{name} designs gear that works hard and looks good doing it.",
          "## Tested properly",
          "Explain how you test your products.",
        ]),
      },
      {
        title: "Warranty",
        body: about([
          "## What's covered",
          "- Manufacturing faults\n- Battery problems within the warranty period",
          "## How to claim",
          "Email us your order number and a photo of the problem.",
        ]),
      },
    ],
    collections: ["Audio", "Charging", "Cases", "Desk setup", "Bundles"],
    tips: {
      photos: "Use clean studio shots on a dark or white background, plus one photo of the product in use.",
      words: "Lead with what it does for people, then list the specs.",
      products: "Add colours and models as options, and list compatibility in each description.",
    },
  },
];

export const findTemplate = (id?: string) => SITE_TEMPLATES.find((t) => t.id === id);

const fill = (value: string, name: string) => value.replaceAll("{name}", name);

/**
 * Restyle a store with a template. The look and homepage blocks are replaced; the hero keeps the
 * owner's own description; the owner's products, collections, pages and menu are kept, and starter
 * pages are only added where the store has no page with that address.
 */
export function applyTemplate(site: StoreSite, template: SiteTemplate): StoreSite {
  const pages = [...site.pages];
  const navigation = [...site.navigation];
  for (const page of template.pages) {
    const slug = siteSlug(page.title);
    if (pages.length >= 12 || pages.some((p) => p.slug === slug)) continue;
    const id = `${template.id}-${slug}`.slice(0, 100);
    pages.push({ id, slug, title: page.title, body: fill(page.body, site.name) });
    if (navigation.length < 10) navigation.push({ label: page.title, target: `page:${id}` });
  }
  return {
    ...site,
    template: template.id,
    look: { ...template.look },
    announcement: site.announcement || template.announcement,
    sections: template.sections.map((block, i) => ({
      id: `${block.type}-${i + 1}`,
      type: block.type,
      enabled: block.enabled ?? (block.type !== "collections" || site.mode === "catalog"),
      // A sample quote is never published as if a customer said it: the owner pastes a real one.
      title: block.type === "quote" ? "" : fill(block.title, site.name),
      text: block.type === "hero" ? site.description : fill(block.text, site.name),
    })),
    pages,
    navigation,
  };
}

export type QualityCheck = { id: string; label: string; hint: string; step: string; done: boolean };

/** What a store still needs before it looks finished, in the order worth fixing. */
export function siteQuality(
  site: StoreSite,
  products: { id: string; image: string | null; draft: boolean }[],
): QualityCheck[] {
  const members = products.filter((p) => site.productIds.includes(p.id));
  const on = (type: SiteSection["type"]) => site.sections.some((s) => s.enabled && s.type === type);
  const words = site.pages.reduce((n, p) => n + pageText(p).split(/\s+/).filter(Boolean).length, 0);
  const catalog = site.mode === "catalog";
  return [
    { id: "design", label: "Choose a design", hint: "Start from a template made for your kind of shop.", step: "design", done: !!site.template },
    { id: "brand", label: "Describe your brand", hint: "One or two sentences about what you sell and who it's for.", step: "basics", done: site.description.trim().length >= 30 },
    { id: "logo", label: "Add your logo", hint: "A logo makes your shop feel like a real brand.", step: "basics", done: !!site.logoPath },
    { id: "products", label: catalog ? "Add at least 4 products" : "Add your product", hint: "Shops with a few products to compare feel more trustworthy.", step: "products", done: members.filter((p) => !p.draft).length >= (catalog ? 4 : 1) },
    { id: "photos", label: "Give every product a photo", hint: "Products without photos rarely sell.", step: "products", done: members.length > 0 && members.every((p) => p.image) },
    ...(catalog
      ? [{ id: "collections", label: "Group products into collections", hint: "Collections help shoppers find what they want.", step: "collections", done: site.collections.some((c) => c.productIds.length > 0) }]
      : []),
    { id: "hero", label: "Add a homepage photo", hint: "Your best photo, shown large at the top of your shop.", step: "home", done: !!site.heroImagePath || !!site.heroProductId },
    { id: "about", label: "Tell your story", hint: "An About page of at least 80 words. Replace any starter text with your own.", step: "pages", done: words >= 80 && !site.pages.some((p) => /Describe|Explain|Tell (people|visitors|shoppers)|Say (where|which|here)|List (your|the)|Give the/.test(pageText(p))) },
    { id: "visible", label: "Show products on your homepage", hint: "Turn on a product block in Homepage.", step: "home", done: on("products") },
  ];
}
