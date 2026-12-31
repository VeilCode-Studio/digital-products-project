// What every store's privacy page says about counting visits (lib/visits.ts) and the cookies it uses. One wording, so
// a page can't promise something the counter doesn't do: change the two together.

/** The day this wording last changed. A policy page shows this date when it is newer than the merchant's own. */
export const VISIT_PRIVACY_UPDATED = "2026-12-31";
const latest = (a: string, b: string) => (Date.parse(a) > Date.parse(b) ? a : b);
export const privacyUpdated = (own: string) => latest(own, VISIT_PRIVACY_UPDATED);

export const VISIT_SECTION = {
  heading: "Counting visits",
  paragraphs: [
    "We count visits to see how many people come, which products they look at and how far they get towards buying. For each visit we keep a random number, the day, where you came from (such as a link, an ad or another website), the products you looked at or put in your bag, and whether you checked out and paid.",
    "We don't keep your name, email address, IP address, location or device with it. The random number, the products and the link to your checkout are deleted within 7 days. After that only daily totals are left, and they don't identify you.",
    "In the UK and the European Economic Area we ask first, and remember nothing about your visit unless you agree. Without your agreement we only add one to that day's number of arrivals. Wherever you are, you can say no under “Your privacy choices” on this page. Shopping and checkout work the same either way.",
  ],
};

/** The store's own cookies, in words. Ad companies' cookies are described where a store uses them. */
export const STORE_COOKIES = [
  "The store needs some storage in your browser to work: it keeps your bag, the items you save, the country you pick for delivery, the pop-ups you've seen and your privacy choice.",
  "To count visits it uses two cookies of its own, set only as described under “Counting visits”. One holds the random number for your visit and goes after 30 minutes without activity. The other remembers where you came from for up to 30 days, and we record that with your order if you buy.",
  "If you open one of our short links (for example from a video) or a creator's link, we set a small cookie for 30 days that remembers which link it was, so the sale is credited to it. It holds only the link's name, nothing about you.",
];
