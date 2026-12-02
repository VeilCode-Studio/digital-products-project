// Complete themes: a finished storefront to start from. Each one pairs a design (lib/site-templates.ts)
// with everything a new shop is missing: photos for the homepage, collection tiles and story, plus
// sample products with several photos, prices and options, all as drafts. Installing one
// (lib/theme-install.ts) copies the photos into the workspace, so the owner can swap any of them,
// rename and re-price the products, and add or remove homepage blocks like any other storefront.
//
// Photos live in public/themes/<id>/ and come from Unsplash (free for commercial use, no attribution
// required). None show another company's branding.

export type ThemeProduct = {
  key: string;
  name: string;
  tagline: string;
  description: string;
  /** Photo files in public/themes/<id>/, in gallery order. */
  photos: string[];
  /** One price for a single option, or one variant per option. Prices in cents. */
  price?: number;
  variants?: { options: Record<string, string>; price: number; photo?: string }[];
  headline: string;
  highlights: string[];
  benefits: { icon: string; title: string; text: string }[];
  specs: { label: string; value: string }[];
  faq: { question: string; answer: string }[];
};

/** Where a theme's button or tile leads: the shop, a collection by name, or a product by key. */
export type ThemeLink = "shop" | `collection:${string}` | `product:${string}`;
export type ThemeBlock = {
  type: import("./store-site").SiteSection["type"];
  title?: string;
  text?: string;
  photo?: string;
  layout?: "left" | "right" | "grid" | "mosaic";
  tone?: "soft" | "accent" | "dark";
  spacing?: "compact" | "roomy";
  align?: "center";
  button?: { label: string; to: ThemeLink };
  /** The product a spotlight shows, by key. */
  product?: string;
  items?: { title: string; text: string; photo?: string; to?: ThemeLink }[];
};

export type CompleteTheme = {
  id: string;
  /** The design it uses (SITE_TEMPLATES). */
  template: string;
  name: string;
  kind: string;
  summary: string;
  /** Shown on the theme card. */
  cover: string;
  storeName: string;
  description: string;
  heroImage: string;
  /** The homepage, top to bottom. */
  homepage: ThemeBlock[];
  collections: { name: string; description: string; photo: string; products: string[] }[];
  /** Product keys shown in the homepage's featured block, in order. */
  featured: string[];
  products: ThemeProduct[];
  currency: "usd";
  badges: string[];
  guarantee: string;
};

const sizes = (price: number, list: string[]) => list.map((size) => ({ options: { Size: size }, price }));

export const COMPLETE_THEMES: CompleteTheme[] = [
  {
    id: "hearth",
    template: "hearth",
    name: "Hearth",
    kind: "Furniture & home",
    summary: "A warm, airy furniture shop with room-by-room collections, big lifestyle photos and six sample pieces.",
    cover: "hero.jpg",
    storeName: "Hearth & Oak",
    description: "Solid, comfortable furniture for rooms you actually live in.",
    heroImage: "hero.jpg",
    homepage: [
      { type: "hero", title: "Rooms that feel like home", text: "Solid, comfortable furniture for rooms you actually live in.", button: { label: "Shop the living room", to: "collection:Living room" } },
      { type: "collections", title: "Shop by room" },
      { type: "spotlight", title: "Our best seller", product: "hale", text: "Full-grain leather that only gets better, on a frame built to outlast trends.", tone: "soft" },
      { type: "products", title: "Best sellers", text: "Our most-loved pieces, made to be lived with." },
      { type: "feature", title: "Made for real life", text: "Kids, pets, Sunday naps and long dinners. Every piece is built from solid wood and tough fabrics, then tested the way you'll actually use it.", photo: "hale-3.jpg", layout: "right", button: { label: "Shop sofas", to: "collection:Living room" } },
      {
        type: "gallery", title: "Find your room", text: "Tap a room to shop the pieces in it.", layout: "mosaic",
        items: [
          { title: "Living room", text: "Sofas and armchairs", photo: "col-living.jpg", to: "collection:Living room" },
          { title: "Dining", text: "Chairs for long dinners", photo: "col-dining.jpg", to: "collection:Dining" },
          { title: "Bedroom", text: "Calm and simple", photo: "col-bedroom.jpg", to: "collection:Bedroom" },
          { title: "Reading corner", text: "Sunny Wingback Armchair", photo: "sunny-2.jpg", to: "product:sunny" },
          { title: "Lighting", text: "Warm light everywhere", photo: "arc-2.jpg", to: "collection:Lighting" },
          { title: "Warm and layered", text: "Shop the living room", photo: "story.jpg", to: "collection:Living room" },
        ],
      },
      { type: "banner", title: "Try it at home for 100 nights", text: "Free delivery to the room of your choice, and free collection if it's not right.", photo: "banner.jpg", button: { label: "Shop everything", to: "shop" } },
      { type: "story", title: "Built slowly, made to stay", text: "We started in a small workshop with one idea: furniture should get better with age, not end up on the curb. Every piece is designed to be sat on, slept on and lived around for years.\n\nTell your own story here: who makes your pieces, where, and why it matters to you.", photo: "col-dining.jpg" },
      {
        type: "faq", title: "Questions, answered", align: "center",
        items: [
          { title: "How long does delivery take?", text: "In-stock pieces usually arrive within 2 weeks. We'll email you to book a delivery day." },
          { title: "Can I return something?", text: "Yes. You have 100 nights to decide, and we'll collect it for free if it isn't right." },
          { title: "Do I need to assemble anything?", text: "Sofas and chairs arrive ready to use. Our team builds beds in your room." },
        ],
      },
      { type: "values", title: "Why {name}", text: "Solid wood frames\nFree delivery\n100-night trial\n5-year guarantee", tone: "dark", align: "center" },
      { type: "newsletter", title: "Rooms worth coming home to", text: "New pieces, styling ideas and the occasional sale. No spam." },
    ],
    collections: [
      { name: "Living room", description: "Sofas, armchairs and the lamps to read by.", photo: "col-living.jpg", products: ["hale", "juniper", "sunny"] },
      { name: "Bedroom", description: "Calm, simple pieces for better sleep.", photo: "col-bedroom.jpg", products: ["bed"] },
      { name: "Dining", description: "Chairs and tables made for long dinners.", photo: "col-dining.jpg", products: ["oslo"] },
      { name: "Lighting", description: "Warm light for every corner.", photo: "col-lighting.jpg", products: ["arc"] },
    ],
    featured: ["hale", "sunny", "juniper", "oslo", "arc", "bed"],
    currency: "usd",
    badges: ["Free delivery", "100-night trial", "Secure checkout"],
    guarantee: "Free delivery to your room of choice. Not right? Return it within 100 nights and we'll collect it for free.",
    products: [
      {
        key: "hale", name: "Hale Leather Sofa", tagline: "Three seats, deep cushions, leather that softens with age",
        description: "A low, generous three-seater in full-grain leather that gets better every year you sit on it.",
        photos: ["hale-1.jpg", "hale-2.jpg", "hale-3.jpg"], price: 129000,
        headline: "The sofa you'll still love in ten years",
        highlights: ["Full-grain leather that develops a rich patina", "Kiln-dried hardwood frame", "Feather-wrapped seat cushions", "Arrives fully assembled"],
        benefits: [
          { icon: "award", title: "Built to last", text: "A solid hardwood frame and corner-blocked joints." },
          { icon: "feather", title: "Sink-in comfort", text: "Feather-wrapped foam that keeps its shape." },
          { icon: "truck", title: "White-glove delivery", text: "Placed in your room, packaging taken away." },
        ],
        specs: [{ label: "Width", value: "214 cm" }, { label: "Depth", value: "92 cm" }, { label: "Seat height", value: "44 cm" }, { label: "Material", value: "Full-grain leather, oak legs" }],
        faq: [{ question: "Will the leather mark?", answer: "Full-grain leather picks up character over time. Most marks fade with a little warmth from your hand." }, { question: "How is it delivered?", answer: "Two people bring it to the room you choose and take the packaging away." }],
      },
      {
        key: "juniper", name: "Juniper Velvet Sofa", tagline: "Soft velvet in two rich colours",
        description: "A mid-century shape in plush velvet, with slim tapered legs that keep it light in any room.",
        photos: ["juniper-1.jpg", "juniper-2.jpg"],
        variants: [
          { options: { Colour: "Emerald" }, price: 98000, photo: "juniper-1.jpg" },
          { options: { Colour: "Rust" }, price: 98000, photo: "juniper-2.jpg" },
        ],
        headline: "A splash of colour you can sink into",
        highlights: ["Stain-resistant performance velvet", "Removable seat cushions", "Solid wood tapered legs"],
        benefits: [
          { icon: "palette", title: "Two rich colours", text: "Deep emerald or warm rust." },
          { icon: "droplet", title: "Easy to clean", text: "Performance velvet wipes clean with a damp cloth." },
          { icon: "shield-check", title: "5-year frame guarantee", text: "If the frame fails, we replace it." },
        ],
        specs: [{ label: "Width", value: "198 cm" }, { label: "Depth", value: "88 cm" }, { label: "Material", value: "Performance velvet, beech legs" }],
        faq: [{ question: "Can I order a fabric sample?", answer: "Yes. Ask us and we'll post a small swatch of each colour for free." }],
      },
      {
        key: "sunny", name: "Sunny Wingback Armchair", tagline: "A reading chair with a high, cosy back",
        description: "A classic wingback updated with a softer shape and a cheerful mustard weave. The chair everyone ends up fighting over.",
        photos: ["sunny-1.jpg", "sunny-2.jpg", "sunny-3.jpg"], price: 54000,
        headline: "Your new favourite seat",
        highlights: ["High back that supports your head", "Textured mustard weave", "Solid wood legs"],
        benefits: [
          { icon: "smile", title: "Made for reading", text: "The wings keep out draughts and hold you in." },
          { icon: "award", title: "Hand-finished", text: "Every chair is checked by hand before it ships." },
          { icon: "rotate-ccw", title: "Easy returns", text: "100 nights to decide it's the one." },
        ],
        specs: [{ label: "Width", value: "78 cm" }, { label: "Height", value: "104 cm" }, { label: "Seat height", value: "45 cm" }],
        faq: [{ question: "Is it comfortable for long sitting?", answer: "Yes. The seat uses high-density foam with a soft topper, so it stays supportive for hours." }],
      },
      {
        key: "oslo", name: "Oslo Dining Chair", tagline: "Upholstered comfort for long dinners",
        description: "A curved, fully upholstered dining chair on solid oak legs. Comfortable enough to linger long after dessert.",
        photos: ["oslo-1.jpg", "oslo-2.jpg", "oslo-3.jpg"],
        variants: [
          { options: { Pack: "Single chair" }, price: 12900 },
          { options: { Pack: "Set of 2" }, price: 24500 },
          { options: { Pack: "Set of 4" }, price: 46900 },
        ],
        headline: "Dinners that last a little longer",
        highlights: ["Curved back that hugs you", "Solid oak legs", "Wipe-clean woven fabric"],
        benefits: [
          { icon: "heart", title: "Seriously comfy", text: "A padded seat and curved back for long meals." },
          { icon: "leaf", title: "Solid oak", text: "From responsibly managed forests." },
          { icon: "gift", title: "Better in sets", text: "Save when you buy two or four." },
        ],
        specs: [{ label: "Width", value: "52 cm" }, { label: "Height", value: "82 cm" }, { label: "Seat height", value: "46 cm" }],
        faq: [{ question: "Do the chairs stack?", answer: "No, but they're light enough to move easily, at about 6 kg each." }],
      },
      {
        key: "arc", name: "Arc Floor Lamp", tagline: "Soft, directed light for reading corners",
        description: "A steel floor lamp with an adjustable shade that tilts to exactly where you need it.",
        photos: ["col-lighting.jpg", "arc-2.jpg"], price: 18900,
        headline: "Light exactly where you want it",
        highlights: ["Tilting, adjustable shade", "Powder-coated steel", "Foot switch"],
        benefits: [
          { icon: "sun", title: "Warm, even light", text: "Works with any standard warm LED bulb." },
          { icon: "zap", title: "Foot switch", text: "On and off without bending down." },
          { icon: "shield-check", title: "2-year guarantee", text: "Covered for parts and wiring." },
        ],
        specs: [{ label: "Height", value: "160 cm" }, { label: "Shade", value: "Steel, 30 cm" }, { label: "Bulb", value: "E27, up to 60 W (not included)" }],
        faq: [{ question: "Is a bulb included?", answer: "No. Any E27 bulb up to 60 W works. We recommend a warm white LED." }],
      },
      {
        key: "bed", name: "Linen Bed Frame", tagline: "A softly upholstered bed with a tall headboard",
        description: "A calm, upholstered bed frame in washed linen with a tall, padded headboard to lean against.",
        photos: ["bed-1.jpg", "col-bedroom.jpg"],
        variants: sizes(99000, ["Double", "Queen", "King"]).map((variant, i) => ({ ...variant, price: [89000, 99000, 112000][i] })),
        headline: "Sleep somewhere softer",
        highlights: ["Tall padded headboard", "Washed linen upholstery", "Sprung slats included"],
        benefits: [
          { icon: "moon", title: "Quiet and solid", text: "No creaks, no wobbles." },
          { icon: "feather", title: "Soft to lean on", text: "Read in bed in comfort." },
          { icon: "truck", title: "Assembled for you", text: "Our team builds it in your bedroom." },
        ],
        specs: [{ label: "Headboard height", value: "120 cm" }, { label: "Material", value: "Washed linen, pine frame" }],
        faq: [{ question: "Does it include a mattress?", answer: "No. It fits any standard mattress of the size you choose." }],
      },
    ],
  },
  {
    id: "glow",
    template: "glow",
    name: "Glow",
    kind: "Beauty & skincare",
    summary: "A soft, natural skincare shop with routine-based collections, ingredient-led product pages and six sample products.",
    cover: "hero.jpg",
    storeName: "Glow Botanica",
    description: "Gentle, plant-powered skincare for every day.",
    heroImage: "hero.jpg",
    homepage: [
      { type: "hero", title: "Skin that feels like you again", text: "Gentle, plant-powered skincare for every day.", button: { label: "Shop bestsellers", to: "shop" } },
      { type: "products", title: "Bestsellers", text: "The products our customers reach for every day." },
      { type: "spotlight", title: "The one to start with", product: "oil", text: "Three drops at night. A silky blend of plant oils that sinks in fast and leaves skin soft by morning.", tone: "soft" },
      { type: "collections", title: "Shop your routine" },
      { type: "feature", title: "A ten-minute reset", text: "Once or twice a week, smooth on the Clay Reset Mask, put your feet up and rinse. Skin feels fresh and soft, never tight.", photo: "mask-2.jpg", button: { label: "Shop the mask", to: "product:mask" } },
      { type: "values", title: "What goes in, and what doesn't", text: "Short ingredient lists\nFragrance-free options\nNever tested on animals\nRecyclable glass", tone: "accent", align: "center" },
      {
        type: "gallery", title: "Your routine, step by step", text: "Tap a step to shop it.", layout: "grid",
        items: [
          { title: "1. Serum", text: "Daily Glow Serum", photo: "serum-2.jpg", to: "product:serum" },
          { title: "2. Oil", text: "Botanical Face Oil", photo: "oil-3.jpg", to: "product:oil" },
          { title: "3. Massage", text: "Rose Quartz Gua Sha Set", photo: "guasha-2.jpg", to: "product:guasha" },
          { title: "Weekly", text: "Clay Reset Mask", photo: "col-masks.jpg", to: "product:mask" },
          { title: "Body", text: "Whipped Body Balm", photo: "balm-2.jpg", to: "product:balm" },
          { title: "Finish", text: "Soft-Focus Compact Powder", photo: "compact-2.jpg", to: "product:compact" },
        ],
      },
      { type: "banner", title: "Your evening ritual, sorted", text: "Pair the face oil with the gua sha set for a five-minute wind-down.", photo: "banner.jpg", button: { label: "Shop tools", to: "collection:Tools & makeup" } },
      { type: "story", title: "Small batches, simple formulas", text: "We make skincare the slow way: in small batches, with short ingredient lists you can actually read.\n\nTell your own story here: who formulates your products, what goes into them and what you leave out.", photo: "story.jpg" },
      {
        type: "faq", title: "Good to know",
        items: [
          { title: "Which products should I start with?", text: "Start with the Botanical Face Oil at night and the Daily Glow Serum in the morning. Add the mask once a week." },
          { title: "Are your products tested on animals?", text: "Never. Say here which certifications you hold, if any." },
          { title: "What if something doesn't suit my skin?", text: "Tell us within 30 days and we'll refund you." },
        ],
      },
      { type: "newsletter", title: "Join the glow list", text: "Skin tips, new launches and members-only offers." },
    ],
    collections: [
      { name: "Serums & oils", description: "Concentrated care for a brighter, smoother look.", photo: "col-serums.jpg", products: ["oil", "serum"] },
      { name: "Moisturisers", description: "Rich, comforting hydration.", photo: "col-moisture.jpg", products: ["balm"] },
      { name: "Masks", description: "A weekly reset for tired skin.", photo: "col-masks.jpg", products: ["mask"] },
      { name: "Tools & makeup", description: "The finishing touches.", photo: "col-tools.jpg", products: ["guasha", "compact"] },
    ],
    featured: ["oil", "serum", "balm", "mask", "guasha", "compact"],
    currency: "usd",
    badges: ["Free shipping over $50", "Cruelty free", "30-day returns"],
    guarantee: "Free shipping on orders over $50. If something doesn't suit your skin, tell us within 30 days for a refund.",
    products: [
      {
        key: "oil", name: "Botanical Face Oil", tagline: "A lightweight nightly oil for soft, glowing skin",
        description: "A silky blend of plant oils that sinks in quickly and leaves skin soft, never greasy.",
        photos: ["col-serums.jpg", "oil-2.jpg", "oil-3.jpg", "oil-4.jpg"],
        variants: [{ options: { Size: "15 ml" }, price: 2400 }, { options: { Size: "30 ml" }, price: 3800 }],
        headline: "Three drops to softer skin",
        highlights: ["Lightweight, fast-absorbing blend", "For all skin types", "Fragrance free", "Glass bottle with dropper"],
        benefits: [
          { icon: "droplet", title: "Deep comfort", text: "Locks in moisture overnight." },
          { icon: "leaf", title: "Plant-powered", text: "A short list of plant oils, nothing else." },
          { icon: "sparkles", title: "Healthy glow", text: "Skin looks smoother and brighter by morning." },
        ],
        specs: [{ label: "Skin type", value: "All, including sensitive" }, { label: "How to use", value: "Warm 3 drops between palms and press onto clean skin at night" }],
        faq: [{ question: "Is it right for sensitive skin?", answer: "It's a short, fragrance-free formula. If your skin is sensitive, try it on a small patch first." }, { question: "Can I use it in the morning?", answer: "Yes, under sunscreen. Use one or two drops." }],
      },
      {
        key: "serum", name: "Daily Glow Serum", tagline: "A water-light serum for brighter-looking skin",
        description: "A fresh, water-light serum to use morning and night before your moisturiser.",
        photos: ["serum-1.jpg", "serum-2.jpg"], price: 3200,
        headline: "Your brightest skin, every day",
        highlights: ["Water-light texture", "Layers under makeup", "Morning and night"],
        benefits: [
          { icon: "sun", title: "Brighter look", text: "Helps skin look even and radiant." },
          { icon: "droplet", title: "Featherlight", text: "Absorbs in seconds." },
          { icon: "heart", title: "Gentle", text: "Made for everyday use." },
        ],
        specs: [{ label: "Size", value: "30 ml" }, { label: "How to use", value: "Two drops on clean skin, then moisturise" }],
        faq: [{ question: "Can I use it with other serums?", answer: "Apply it first, then layer thicker products on top." }],
      },
      {
        key: "balm", name: "Whipped Body Balm", tagline: "A rich, melting balm for dry skin",
        description: "A whipped balm that melts into skin and keeps it comfortable all day.",
        photos: ["col-moisture.jpg", "balm-2.jpg"], price: 2600,
        headline: "Comfort in a jar",
        highlights: ["Melts on contact", "Long-lasting comfort", "Lightly scented"],
        benefits: [
          { icon: "feather", title: "Whipped texture", text: "Light to apply, rich on skin." },
          { icon: "droplet", title: "All-day moisture", text: "Ideal after a shower." },
          { icon: "recycle", title: "Refillable jar", text: "Glass you can use again." },
        ],
        specs: [{ label: "Size", value: "100 ml" }, { label: "Use on", value: "Body, hands and elbows" }],
        faq: [{ question: "Is it suitable for the face?", answer: "It's made for the body. For your face, try the Botanical Face Oil." }],
      },
      {
        key: "mask", name: "Clay Reset Mask", tagline: "A weekly clay mask for clearer-looking skin",
        description: "A creamy clay mask that leaves skin feeling fresh and smooth, without that tight, dry feeling.",
        photos: ["col-masks.jpg", "mask-2.jpg", "hero.jpg"], price: 2900,
        headline: "Ten minutes to fresher skin",
        highlights: ["Creamy, non-drying clay", "Use once or twice a week", "Rinses off easily"],
        benefits: [
          { icon: "timer", title: "Ten-minute ritual", text: "Apply, relax, rinse." },
          { icon: "sparkles", title: "Smoother feel", text: "Skin feels clean and soft." },
          { icon: "leaf", title: "Mineral clay", text: "A simple, gentle formula." },
        ],
        specs: [{ label: "Size", value: "75 ml" }, { label: "How to use", value: "Apply a thin layer, leave 10 minutes, rinse with warm water" }],
        faq: [{ question: "How often should I use it?", answer: "Once or twice a week is plenty for most skin." }],
      },
      {
        key: "guasha", name: "Rose Quartz Gua Sha Set", tagline: "A facial roller and gua sha stone",
        description: "A cool rose quartz roller and gua sha stone for a relaxing facial massage routine.",
        photos: ["col-tools.jpg", "guasha-2.jpg"], price: 2900,
        headline: "A five-minute massage ritual",
        highlights: ["Cool to the touch", "Roller and gua sha stone", "Gift box included"],
        benefits: [
          { icon: "gem", title: "Rose quartz", text: "Polished smooth stone." },
          { icon: "smile", title: "Relaxing", text: "A calming end to the day." },
          { icon: "gift", title: "Gift-ready", text: "Arrives in a keepsake box." },
        ],
        specs: [{ label: "Includes", value: "Facial roller, gua sha stone, box" }],
        faq: [{ question: "How do I clean it?", answer: "Wipe with warm, soapy water and dry with a soft cloth." }],
      },
      {
        key: "compact", name: "Soft-Focus Compact Powder", tagline: "A sheer powder that blurs and sets",
        description: "A sheer, finely milled powder that softens shine and sets makeup with a natural finish.",
        photos: ["compact-1.jpg", "compact-2.jpg"],
        variants: [{ options: { Shade: "Light" }, price: 2200 }, { options: { Shade: "Medium" }, price: 2200 }, { options: { Shade: "Deep" }, price: 2200 }],
        headline: "A soft-focus finish, anywhere",
        highlights: ["Sheer, natural finish", "Mirror and puff included", "Three shades"],
        benefits: [
          { icon: "eye", title: "Blurs shine", text: "Softens without looking powdery." },
          { icon: "palette", title: "Three shades", text: "Light, medium and deep." },
          { icon: "heart", title: "Pocket-sized", text: "Touch up anywhere." },
        ],
        specs: [{ label: "Weight", value: "9 g" }, { label: "Finish", value: "Natural matte" }],
        faq: [{ question: "Which shade should I choose?", answer: "It's sheer, so pick the shade closest to your skin tone." }],
      },
    ],
  },
  {
    id: "maison",
    template: "maison",
    name: "Maison",
    kind: "Fashion",
    summary: "A clean, editorial clothing shop with collections, size options and six sample pieces ready to restyle.",
    cover: "hero.jpg",
    storeName: "Maison Nord",
    description: "Considered everyday clothing, made to be worn often.",
    heroImage: "hero.jpg",
    homepage: [
      { type: "hero", title: "Wear it often. Keep it long.", text: "Considered everyday clothing, made to be worn often.", button: { label: "Shop new in", to: "shop" } },
      { type: "products", title: "New in" },
      {
        type: "gallery", title: "The lookbook", text: "Tap a look to shop it.", layout: "mosaic",
        items: [
          { title: "The everyday tee", text: "Essential Cotton Tee", photo: "tee-2.jpg", to: "product:tee" },
          { title: "Wide-leg denim", text: "Wide-Leg Jeans", photo: "jeans-1.jpg", to: "product:jeans" },
          { title: "Summer denim", text: "Denim Shirt Dress", photo: "dress-1.jpg", to: "product:dress" },
          { title: "Smart, relaxed", text: "Tailored Check Blazer", photo: "blazer-1.jpg", to: "product:blazer" },
          { title: "Night out", text: "Biker Leather Jacket", photo: "leather-2.jpg", to: "product:leather" },
          { title: "Soft layers", text: "Fringed Knit Poncho", photo: "col-knitwear.jpg", to: "product:poncho" },
        ],
      },
      { type: "collections", title: "Shop by category" },
      { type: "feature", title: "Denim, done properly", text: "Rigid cotton denim in easy shapes that soften as you wear them. Cut to last for years, not one season.", photo: "jeans-3.jpg", layout: "right", tone: "soft", button: { label: "Shop denim", to: "collection:Denim" } },
      { type: "spotlight", title: "Investment piece", product: "leather", text: "Soft lamb leather, a classic biker cut and silver-tone hardware. The jacket you'll still wear in ten years.", tone: "dark" },
      { type: "banner", title: "The new season edit", text: "Easy layers and everyday denim, made to be worn together.", photo: "banner.jpg", button: { label: "Shop outerwear", to: "collection:Outerwear" } },
      { type: "story", title: "Fewer, better clothes", text: "We design a small collection of pieces that work together and last for years, not one season.\n\nTell your own story here: where your clothes are made, by whom and what they're made from.", photo: "story.jpg" },
      {
        type: "faq", title: "Fit and care",
        items: [
          { title: "How do your clothes fit?", text: "Most pieces are relaxed. Each product page says how it fits and whether to size up or down." },
          { title: "Can I return something?", text: "Yes, free within 30 days if it's unworn with the tags still on." },
          { title: "How should I wash denim?", text: "Inside out, cold and not too often. It keeps the colour and shape for longer." },
        ],
      },
      { type: "values", title: "", text: "Organic cotton\nFree returns\nMade in small runs\nDesigned to last", spacing: "compact", align: "center" },
      { type: "newsletter", title: "Join the list", text: "Early access to new drops and private sales." },
    ],
    collections: [
      { name: "Knitwear", description: "Soft layers for cooler days.", photo: "col-knitwear.jpg", products: ["poncho"] },
      { name: "Outerwear", description: "Jackets built to be lived in.", photo: "col-outerwear.jpg", products: ["leather", "blazer"] },
      { name: "Denim", description: "Easy shapes in sturdy denim.", photo: "col-denim.jpg", products: ["jeans", "dress"] },
      { name: "Essentials", description: "The pieces you reach for every day.", photo: "col-essentials.jpg", products: ["tee"] },
    ],
    featured: ["leather", "tee", "jeans", "poncho", "blazer", "dress"],
    currency: "usd",
    badges: ["Free shipping over $100", "Free returns", "Secure checkout"],
    guarantee: "Free shipping on orders over $100. Free returns within 30 days on anything unworn, with tags attached.",
    products: [
      {
        key: "tee", name: "Essential Cotton Tee", tagline: "Heavyweight cotton, relaxed fit",
        description: "A heavyweight cotton tee with a relaxed shape and a neckline that keeps its form, wash after wash.",
        photos: ["tee-1.jpg", "tee-2.jpg", "tee-3.jpg", "col-essentials.jpg"],
        variants: sizes(2800, ["XS", "S", "M", "L", "XL"]),
        headline: "The tee you'll wear on repeat",
        highlights: ["Heavyweight organic cotton", "Relaxed, boxy fit", "Pre-washed to limit shrinking"],
        benefits: [
          { icon: "leaf", title: "Organic cotton", text: "Soft, breathable and durable." },
          { icon: "rotate-ccw", title: "Keeps its shape", text: "A ribbed neckline that won't sag." },
          { icon: "recycle", title: "Made to last", text: "A tee for years, not months." },
        ],
        specs: [{ label: "Fabric", value: "100% organic cotton, 220 gsm" }, { label: "Fit", value: "Relaxed. Size down for a closer fit" }, { label: "Care", value: "Machine wash cold, dry flat" }],
        faq: [{ question: "How does it fit?", answer: "Relaxed and slightly boxy. If you're between sizes, size down." }],
      },
      {
        key: "leather", name: "Biker Leather Jacket", tagline: "Classic biker cut in soft leather",
        description: "A timeless biker jacket in soft, supple leather with silver-tone hardware.",
        photos: ["col-outerwear.jpg", "leather-2.jpg"],
        variants: sizes(18900, ["S", "M", "L", "XL"]),
        headline: "The jacket that goes with everything",
        highlights: ["Soft lamb leather", "Asymmetric zip", "Fully lined"],
        benefits: [
          { icon: "award", title: "Built to last", text: "Gets better with every wear." },
          { icon: "lock", title: "Zip pockets", text: "Keep your essentials safe." },
          { icon: "star", title: "Timeless cut", text: "Never goes out of style." },
        ],
        specs: [{ label: "Material", value: "Lamb leather, cotton lining" }, { label: "Fit", value: "True to size, cropped at the hip" }],
        faq: [{ question: "Will the leather stretch?", answer: "It softens and moulds to you over the first few weeks of wear." }],
      },
      {
        key: "jeans", name: "Wide-Leg Jeans", tagline: "High rise, wide leg, rigid denim",
        description: "High-rise jeans with a relaxed, wide leg in sturdy rigid denim that softens as you wear it.",
        photos: ["jeans-1.jpg", "col-denim.jpg", "jeans-3.jpg"],
        variants: sizes(7900, ["24", "26", "28", "30", "32"]),
        headline: "Your new everyday denim",
        highlights: ["High rise", "Full-length wide leg", "Rigid cotton denim"],
        benefits: [
          { icon: "thumbs-up", title: "Flattering fit", text: "A high waist that holds you in." },
          { icon: "recycle", title: "Built to last", text: "Rigid denim that softens with you." },
          { icon: "check", title: "Goes with everything", text: "Tees, knits and blazers alike." },
        ],
        specs: [{ label: "Fabric", value: "100% cotton denim" }, { label: "Rise", value: "High" }, { label: "Inseam", value: "80 cm" }],
        faq: [{ question: "Do they stretch?", answer: "Rigid denim relaxes a little with wear, so choose a snug fit." }],
      },
      {
        key: "poncho", name: "Fringed Knit Poncho", tagline: "An open-knit layer with fringed hem",
        description: "A soft, open-knit poncho with a fringed hem. Throw it over anything for an easy extra layer.",
        photos: ["col-knitwear.jpg", "hero.jpg"], price: 6800,
        headline: "The easiest layer you'll own",
        highlights: ["Soft open knit", "One size fits most", "Fringed hem"],
        benefits: [
          { icon: "feather", title: "Light and soft", text: "Warm without the weight." },
          { icon: "sun", title: "Year-round", text: "Over a tee or a dress." },
          { icon: "heart", title: "One size", text: "Relaxed and easy to wear." },
        ],
        specs: [{ label: "Fabric", value: "Cotton blend knit" }, { label: "Length", value: "68 cm" }],
        faq: [{ question: "How do I wash it?", answer: "Hand wash cold and dry flat to keep its shape." }],
      },
      {
        key: "blazer", name: "Tailored Check Blazer", tagline: "A softly structured blazer in grey check",
        description: "A relaxed, softly structured blazer in a classic grey check with a two-button front.",
        photos: ["blazer-1.jpg", "blazer-2.jpg"],
        variants: sizes(14900, ["XS", "S", "M", "L"]),
        headline: "Polished, without trying",
        highlights: ["Soft shoulders", "Two-button front", "Two flap pockets"],
        benefits: [
          { icon: "star", title: "Smart or casual", text: "With tailoring or with jeans." },
          { icon: "award", title: "Fully lined", text: "Slides on over any layer." },
          { icon: "check", title: "Easy fit", text: "Relaxed through the body." },
        ],
        specs: [{ label: "Fabric", value: "Wool blend" }, { label: "Fit", value: "Relaxed, true to size" }],
        faq: [{ question: "Is it machine washable?", answer: "Dry clean only to keep the shape crisp." }],
      },
      {
        key: "dress", name: "Denim Shirt Dress", tagline: "A button-through dress in soft denim",
        description: "A button-through shirt dress in soft, washed denim with short sleeves and a gathered skirt.",
        photos: ["dress-1.jpg", "col-denim.jpg"],
        variants: sizes(8900, ["XS", "S", "M", "L"]),
        headline: "Throw on, button up, done",
        highlights: ["Soft washed denim", "Button-through front", "Gathered skirt"],
        benefits: [
          { icon: "sun", title: "Summer-ready", text: "Light and breathable." },
          { icon: "heart", title: "Easy to wear", text: "Dress up or down." },
          { icon: "check", title: "Pockets", text: "Of course it has pockets." },
        ],
        specs: [{ label: "Fabric", value: "100% cotton denim" }, { label: "Length", value: "Midi" }],
        faq: [{ question: "Does it run large?", answer: "It's true to size with a relaxed waist." }],
      },
    ],
  },
];

export const findCompleteTheme = (id: unknown) => COMPLETE_THEMES.find((theme) => theme.id === id);
export const themePhotoUrl = (theme: CompleteTheme, file: string) => `/themes/${theme.id}/${file}`;
