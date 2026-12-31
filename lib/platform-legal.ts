// PodStore's own policy pages: /privacy, /terms, /refunds, /support and /data-deletion. They cover the platform, for the
// people who run stores on it, their shoppers and anyone who visits the site. A shop's own policies are elsewhere: PodStore's
// first shop at /shop/<policy> (lib/site-legal.ts), storefronts in lib/storefront-legal.ts.
// Say only what the app does, and never name a merchant. [text](address) in a paragraph is a link.

import { SUPPORT_EMAIL } from "./platform-email";
import type { LegalKind } from "./site-legal";

/** Change this when the wording here changes, so the pages show the right date. */
export const PLATFORM_LEGAL_UPDATED = "2026-12-31";
export const PLATFORM_LEGAL_TITLES: Record<LegalKind, string> = {
  support: "Support", privacy: "Privacy policy", terms: "Terms of service", refunds: "Subscription refunds", "data-deletion": "Data deletion",
};

type Part = { heading: string; paragraphs: string[]; points?: string[] };
export type PlatformSection = Part & { id?: string; parts?: Part[] };
export type PlatformDocument = { title: string; intro: string; sections: PlatformSection[] };

const EMAIL = `[${SUPPORT_EMAIL}](mailto:${SUPPORT_EMAIL})`;
const GOOGLE_POLICY = "[Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy)";
const GOOGLE_ACCESS = "[your Google Account's connections page](https://myaccount.google.com/connections)";
const FIND_STORE = "Its support address is on the store's support page, linked at the bottom of the store, and you can also reply to your order email.";

export const PLATFORM_LEGAL: Record<LegalKind, PlatformDocument> = {
  privacy: {
    title: PLATFORM_LEGAL_TITLES.privacy,
    intro: "PodStore is a platform for building and running online stores. This policy explains what personal information PodStore handles, why, and what you can do about it, whether you run a store here, shop at one or are just visiting.",
    sections: [
      { heading: "Who this covers", paragraphs: [
        "“Merchants” are people who create a PodStore account to run a store. “Shoppers” are people who visit or buy from a store.",
        "Each store has its own privacy policy, linked at the bottom of that store. The merchant decides what to sell and how to use their customers' information, and PodStore stores and processes it so the store can work. If you have a question about an order, contact the store first.",
      ] },
      { heading: "If you run a store", paragraphs: [
        "When you sign up we keep your store name and email address. Supabase, our database and sign-in provider, holds your sign-in details, with your password only in scrambled form.",
        "We keep what you put into your workspace: products, prices, supplier costs, images, files, store pages, settings, orders and subscribers. We use it to run your store, show you reports and help when you ask.",
        "Stripe handles your subscription payment and we never see or store your full card number. We keep your plan, its status and Stripe's reference numbers.",
        "To see where people get stuck, we record four steps of signing up: opening the form, sending it, verifying the email and reaching the dashboard, and whether you used email or Google. The first two carry a random ID that your browser keeps only until you close the tab; the last two are linked to your account and deleted with it. We don't use this for advertising or share it for marketing. If you picked a plan on the pricing page, we remember it so Billing can show it first.",
        "PodStore's administrators can see your account details, plan, store activity and recent orders so they can support you and keep the platform safe.",
      ] },
      { heading: "If you visit or buy from a store", paragraphs: [
        "When you buy, the store receives your name, email address, order details and, for something that ships, your delivery address and phone number if you give one. You enter card details on Stripe's secure checkout, and PodStore never sees or stores them in full.",
        "If you sign up for a store's emails, ask for a bag reminder or a back-in-stock alert, buy or receive a gift card, or leave a review, we keep what you enter so the store can do what you asked. Stores send marketing emails only to people who agreed to them, such as by ticking a box in the bag, and each one has an unsubscribe link that works straight away. A store may use your review and the name you put on it in its marketing only if you said yes on the review form, and the link in your review email lets you change that or withdraw the review.",
        "In some of those emails we note whether a link was clicked, once for each email, and whether the reader then ordered or unsubscribed, so the store knows which emails are useful. We don't note who opened an email, where from or on what device.",
        "Each store counts its visits: a random number for the visit, the day, where you came from, the products you looked at or put in your bag, and whether you checked out and paid. It holds no name, email address, IP address, location or device. The number and its link to a checkout are deleted within 7 days, and only daily totals stay. In the UK and the European Economic Area a store asks you first, and without your agreement only adds one to that day's number of arrivals. Every store's privacy policy has a place to say no.",
        "If you arrive from an ad, a link or another website and allow it, we record that with your order so the store can see what leads to sales. When someone opens one of a store's short links, we count the click with its country and type of device, not who they are.",
      ] },
      { heading: "If you visit PodStore or email us", paragraphs: [
        "You can read PodStore's own pages without giving us your details. If you email us, we keep the message and your address so we can answer you.",
        "Our hosting provider keeps short-lived technical logs, such as IP address, browser type and the pages requested, to keep the site secure and working.",
      ] },
      { heading: "Services that run PodStore", paragraphs: ["These providers handle information for every store. Each receives only what its job needs."], points: [
        "Vercel hosts PodStore, so page requests and technical logs pass through it. If a merchant registers a domain through PodStore, Vercel also receives the contact details the registration needs.",
        "Supabase stores PodStore's data and files, and merchants' sign-in details.",
        "Stripe takes payments. It receives the details you enter at checkout and what you're buying, for merchants' subscriptions as well as shoppers' orders.",
        "Resend sends receipts, download links and account emails. It receives your email address and the message.",
        "Amazon Web Services sends stores' marketing emails. It receives your email address and the message, and tells us if an email bounced or was reported as spam.",
        "Sentry tells us when something breaks. Its reports say what failed and on which page; we strip out email addresses, cookies, form contents and the private part of links before they are sent.",
      ] },
      { heading: "Services a merchant connects or uses", paragraphs: ["These receive information only from stores whose merchant chooses to use them. Each handles it under its own privacy policy."], points: [
        "Stripe, to be paid by shoppers: when a merchant connects their own Stripe account, we keep its ID, country and status. Orders from that store are paid into that account, where the merchant can see the buyer's payment details.",
        "Printful, to print and ship products: designs and product details, and for an order the shopper's name, delivery address, email address, phone number if given, and the items.",
        "CJ Dropshipping, to supply and ship products: for an order, the shopper's name, delivery address, phone number if given, and the items.",
        "Pinterest: with an account connected, we read its profile, boards, Pins, product feeds and ad audience insights, and send the Pins the merchant publishes. If the store also uses Pinterest's advertising tag, Pinterest learns which pages and products a shopper viewed and what they ordered, and may receive their email address, name and delivery area in scrambled (hashed) form.",
        "Meta and TikTok advertising: if a store uses their pixels, they learn which pages and products a shopper viewed, and what they ordered and its value. They may also receive contact details, such as an email address or phone number, in scrambled (hashed) form to match a sale to an ad.",
        "AI assistants such as Claude, ChatGPT or Gemini: a connected assistant can read the workspace and prepare drafts, and change live products if the merchant allows it. That includes opening an order with the shopper's name and address.",
      ] },
      { heading: "Advertising choices", paragraphs: [
        "A store that uses advertising tools says so in its own privacy policy, where you can opt out. The tools don't load if you opt out or if your browser sends the Global Privacy Control signal. In the UK and the European Economic Area they load only after you agree.",
        "PodStore doesn't sell personal information. We share it with others only as this policy describes or where the law requires it.",
        "We use Meta's Ad Library to research products. That tool reads public advertising data only. It doesn't receive anything about you, and this site has no Facebook login.",
      ] },
      { id: "google", heading: "Google data", paragraphs: ["PodStore receives information from your Google Account only when you choose to use a Google feature."], parts: [
        { heading: "Signing in with Google", paragraphs: [
          "If you choose Continue with Google, Google sends us your name, email address, profile picture and Google account ID. We use them to create your account and sign you in. Supabase stores them with your account. Signing in gives us no access to your Gmail, Drive, contacts or any other Google service.",
        ] },
        { heading: "Connecting Google Merchant Center", paragraphs: [
          "The Google Merchant Center app is optional, for merchants who want their products on Google. Nothing is shared until you choose to connect and approve it on Google's own screen. We then access only:",
        ], points: [
          "Your list of Merchant Center accounts, so you can choose the one that belongs to your store.",
          "Your website claim, so we can check that your store's address is claimed by that account and help you claim it.",
          "Site verification, so we can show Google that your store's address is yours. This doesn't let us see the other websites you've verified. You can leave it unticked and verify the website yourself.",
          "Your product data source, so your store's products can be sent to Merchant Center and kept up to date.",
          "Your product status, so you can see in PodStore which products Google has approved and what it says needs fixing.",
        ] },
        { heading: "How we store, protect and share it", paragraphs: [
          "The access Google gives us to Merchant Center is encrypted before it is stored, and used only on our servers. We also store which account each storefront uses, the website you claimed and which product data source is yours. We read product statuses from Google each time you look and don't store them. Information travels over encrypted connections.",
          "We don't sell Google data, use it for advertising, or use it to train AI models. We share it only with the providers that host and store PodStore for us (Vercel and Supabase), with Google itself, or where the law requires it. People at PodStore look at your Merchant Center data only if you ask us for help with it, or if it's needed for security or to comply with the law.",
        ] },
        { heading: "How to disconnect and delete it", paragraphs: [
          `You can disconnect Merchant Center in PodStore at any time. That deletes the stored access and the account, website and data source details we keep. Google's verification tag stays on your storefront so your website stays verified; remove the app to take it off. You can also remove PodStore's access, for Merchant Center or for sign-in, on ${GOOGLE_ACCESS}. Products already sent to Google stay in your own Merchant Center account until you remove them there.`,
          "We keep your Google sign-in details for as long as you have an account. To have any Google data we hold deleted, follow the steps on the [data deletion page](/data-deletion).",
        ] },
        { heading: "Google's rules", paragraphs: [
          `PodStore's use of information received from Google APIs, and any transfer of it to another app, will adhere to the ${GOOGLE_POLICY}, including the Limited Use requirements.`,
        ] },
      ] },
      { heading: "Cookies and similar storage", paragraphs: [
        "For merchants, we use cookies to keep you signed in, to complete a sign-in or a connection to another service, and to remember how you like the dashboard laid out.",
        "For merchants we also mark the device you open your own store from, for up to a year, so your visits to it aren't counted.",
        "For shoppers, each store has its own cookies, never shared between stores. One holds a random number for the visit and goes after 30 minutes without activity; one remembers for up to 30 days where you came from, as the link's tags and the website, not who you are; and one keeps your privacy choice for a year. In the UK and the European Economic Area the first two are set only after you agree. If you open a store's short link or a creator's link, a small cookie remembers that link for up to 30 days. Your browser also remembers your bag, the items you save, the pop-ups you've seen and the delivery country you pick.",
        "PodStore's own pages don't use advertising or analytics cookies. Stores that use advertising tools may set those companies' cookies, as described above; in the UK and the European Economic Area only after you agree.",
      ] },
      { heading: "Keeping information safe", paragraphs: [
        "Connections to PodStore are encrypted. The access that services such as Printful and Pinterest give us is encrypted again before it is stored. No system is perfectly secure, so please use a strong password and tell us if something looks wrong.",
      ] },
      { heading: "How long we keep it", paragraphs: [
        "We keep a merchant's workspace, including its orders and subscribers, while the account exists. That includes after a trial or subscription ends, so the work isn't lost.",
        "When a merchant asks us to delete their account, we delete the workspace and their sign-in. We keep a short history of actions on the account, including that it was deleted and why, with the email address partly hidden. Stripe keeps its own payment records under its privacy policy.",
      ] },
      { heading: "Your rights", paragraphs: [
        `You can ask what information we hold about you, or ask us to correct or delete it, by emailing ${EMAIL}. We'll reply within 2 business days. The [data deletion page](/data-deletion) explains how deletion works. Depending on where you live, you may also be able to complain to your local data protection authority.`,
        "Our services and providers may process your information outside your country, including in the United States. PodStore is not intended for children under 13.",
      ] },
      { heading: "Changes", paragraphs: ["If we change this policy, we'll update the date at the top of this page. Significant changes will apply only to information collected after the change. Before using Google data in a new way, we'll tell you and ask for your agreement."] },
      { heading: "Contact", paragraphs: [`Questions about privacy: ${EMAIL}.`] },
    ],
  },
  terms: {
    title: PLATFORM_LEGAL_TITLES.terms,
    intro: "These terms apply when you use PodStore, the platform for building and running online stores. They cover merchants who run a store here and everyone who uses the site. By creating an account you agree to them.",
    sections: [
      { heading: "Who these terms cover", paragraphs: [
        "PodStore provides the tools to build a store, take orders and manage them. “Merchants” are people who use those tools to sell. “Shoppers” are people who visit or buy from a store.",
        "When you buy from a store on PodStore, you buy from that merchant, under the terms linked at the bottom of their store.",
      ] },
      { heading: "Your merchant account", paragraphs: [
        "Give accurate details when you sign up and keep them current. Keep your password and sign-in private. You're responsible for what happens in your account, including anything done by people or AI assistants you give access to. Tell us straight away if you think someone else has got in.",
      ] },
      { heading: "Subscriptions", paragraphs: [
        "Creating, publishing and selling need an active trial or a paid subscription. The [subscription terms](/subscription-terms) cover the trial, prices, renewal, cancellation and what happens when access ends, and are part of these terms.",
      ] },
      { heading: "Your store, products and policies", paragraphs: ["You are the seller of everything in your store. PodStore is not a party to the sale. You're responsible for:"], points: [
        "your products, including their safety, quality and legality, and having the rights to the designs, words, images and files you use;",
        "honest descriptions, prices, stock, shipping costs and delivery times;",
        "the policies your store publishes. PodStore gives you a starting version based on your settings, but you must check that it's right for your business and the places you sell to;",
        "delivering orders, answering customers, and handling returns, refunds and payment disputes, including when a supplier makes or ships the order;",
        "your taxes. PodStore's tax tools and reports help you, but they don't register you for tax or file returns.",
      ] },
      { heading: "Your customers' information", paragraphs: [
        "Use shoppers' information only to run your store, and in line with privacy law and your own privacy policy. Send marketing emails only to people who agreed to receive them. PodStore adds an unsubscribe link to marketing emails, and can pause a store's sending if too many emails bounce or are reported as spam.",
      ] },
      { heading: "Acceptable use", paragraphs: ["Whether you run a store or just use the site, don't use PodStore to:"], points: [
        "break the law, or sell anything that is illegal, unsafe, counterfeit or stolen;",
        "infringe someone else's copyright, trademark, privacy or other rights;",
        "mislead people, impersonate a person or business, or post fake reviews;",
        "send spam, or collect passwords or payment details under false pretences;",
        "spread malware, try to break the site's security, scrape it in bulk, or interfere with other people's use of it;",
        "break the rules of a service you connect, such as Stripe, Google, Pinterest or Printful.",
      ] },
      { heading: "Connected services", paragraphs: [
        "You can use services such as Stripe, Printful, CJ Dropshipping, Pinterest and AI assistants with your store. You choose which ones, and each has its own terms with you. By using one, you let PodStore exchange the information its features need. The [privacy policy](/privacy) lists what each one receives.",
        "We don't control these services, and they can change or stop. Stripe decides when it pays out, and Google and Pinterest decide which products they accept and show. You can disconnect a service at any time, though features that rely on it will stop working.",
      ] },
      { heading: "Your content", paragraphs: [
        "What you add to PodStore stays yours. You allow us to store, copy, resize and display it as needed to run your store and the features you use. PodStore's own software, name and designs stay ours.",
      ] },
      { heading: "Ending or suspending an account", paragraphs: [
        "You can cancel your subscription at any time in Plans & billing. Your saved work stays, and you can still handle orders already paid for.",
        `To close your account for good, email ${EMAIL} from the address you sign in with. The [data deletion page](/data-deletion) explains what we delete. This can't be undone. Finish or refund your open orders first, because you stay responsible to your customers.`,
        "We may suspend or close an account that breaks these terms, puts others at risk or is required to stop by law. While an account is suspended, its stores are offline, sign-in is blocked and subscription charges are paused. If you think we got it wrong, email us.",
      ] },
      { heading: "Our responsibility", paragraphs: [
        "We work to keep PodStore running well, but we can't promise that it will never be interrupted or free of mistakes, and features can change. PodStore's reports, suggestions and policy templates are there to help you; they aren't legal, tax or financial advice.",
        "As far as the law allows, we aren't responsible for merchants' products, sales or policies, or for services we don't control. We don't exclude any liability that the law doesn't allow us to exclude, and nothing in these terms affects consumer rights you have where you live.",
      ] },
      { heading: "Changes", paragraphs: ["We may update these terms, and will change the date at the top of this page when we do."] },
      { heading: "Contact", paragraphs: [`Questions about these terms: ${EMAIL}.`] },
    ],
  },
  refunds: {
    title: PLATFORM_LEGAL_TITLES.refunds,
    intro: "This page is about refunds for PodStore subscriptions. If you bought something from a store on PodStore, that store's own refund policy applies.",
    sections: [
      { heading: "If you bought from a store", paragraphs: [
        `Each store sets its own refund policy, linked at the bottom of the store. Contact the store to ask for a refund. ${FIND_STORE}`,
        "The payment was made to the store, so PodStore can't decide its refunds.",
      ] },
      { heading: "Before you're charged", paragraphs: [
        "Every workspace starts with a 14-day trial. If you choose a plan during the trial, checkout shows the date and amount of your first payment. Cancel before the trial ends to avoid that charge.",
      ] },
      { heading: "Cancelling a subscription", paragraphs: [
        "Cancel in Plans & billing. Cancellation normally takes effect at the end of the trial or period you've paid for, and your subscription doesn't renew after that.",
      ] },
      { heading: "Asking for a refund", paragraphs: [
        `Email ${EMAIL} with your workspace name and invoice reference. Please don't send card details. We review each request individually.`,
      ] },
      { heading: "Other costs", paragraphs: [
        "PodStore charges no transaction fee on your sales. Stripe's processing fees and AI assistant subscriptions are charged by those companies, so ask them about refunds.",
      ] },
      { heading: "Your legal rights", paragraphs: [
        "Nothing on this page limits any rights you have under consumer law where you live. The [subscription terms](/subscription-terms) cover plans and payments in full.",
      ] },
    ],
  },
  support: {
    title: PLATFORM_LEGAL_TITLES.support,
    intro: "Run a store on PodStore? Email us and a real person will reply within 2 business days. Bought something? The store you bought from can help you fastest.",
    sections: [
      { heading: "If you run a store", paragraphs: [
        `Email ${EMAIL} from the address you sign in with. Tell us your store name, what you were doing and what happened. A screenshot helps. Never send passwords or card details.`,
      ], points: [
        "Can't sign in? Use “Forgot your password?” on the [sign-in page](/admin/login), or Continue with Google if your account uses the same address.",
        "Your plan, invoices, payment method and cancellation are in [Plans & billing](/admin/billing). For refunds, see [subscription refunds](/refunds).",
        "To close your account, see [data deletion](/data-deletion).",
      ] },
      { heading: "If you bought from a store", paragraphs: [
        `Contact the store about an order, a download, a delivery or a return. ${FIND_STORE} Include your name and roughly when you ordered.`,
        `Can't find or reach the store? Email ${EMAIL} with the store's web address and we'll help you find the right contact.`,
      ] },
      { heading: "Report a store", paragraphs: [
        `If a store on PodStore is selling something illegal or unsafe, copying someone's work or misleading people, email ${EMAIL} with a link and a short explanation.`,
      ] },
      { heading: "Privacy", paragraphs: [
        "The [privacy policy](/privacy) explains what we keep and why. The [data deletion page](/data-deletion) explains how to have it deleted.",
      ] },
    ],
  },
  "data-deletion": {
    title: PLATFORM_LEGAL_TITLES["data-deletion"],
    intro: "You can ask for your personal information to be deleted at any time. How to ask depends on whether you run a store, bought from one or only visited.",
    sections: [
      { heading: "If you run a store", paragraphs: [
        `Email ${EMAIL} from the address you sign in with, with the subject “Delete my account”. We may ask you to confirm, so no one else can delete your store.`,
        "We cancel your PodStore subscription, disconnect your domains, and delete your workspace: its products, stores, files, orders, subscribers and connections, then your sign-in. This can't be undone, so save anything you need first.",
        "We keep a short history of actions on the account, including that it was deleted and why, with your email address partly hidden.",
      ] },
      { heading: "If you bought from a store or joined its list", paragraphs: [
        `The store holds your order and contact details, so ask the store. ${FIND_STORE} Every marketing email also has an unsubscribe link.`,
        `If you can't reach the store, email ${EMAIL} with the subject “Delete my data”, from the address you used, and name the store.`,
      ] },
      { heading: "If you only visited or emailed us", paragraphs: [
        `Email ${EMAIL} with the subject “Delete my data”, from the address you used to contact us, and we'll delete your messages. You can clear PodStore's cookies in your browser.`,
      ] },
      { heading: "Data from connected services", paragraphs: ["You don't have to close your account to remove a connection. In your dashboard you can disconnect:"], points: [
        "Printful, Pinterest or Google Merchant Center: this deletes the access they gave us.",
        "An AI assistant: this ends its access straight away.",
        "Stripe: this stops new payments to that account through PodStore. We keep the account's ID so past orders can still be refunded, until your workspace is deleted.",
      ] },
      { heading: "Google", paragraphs: [
        `Deleting your account also deletes the name, email address and profile picture Google gave us when you signed in. You can remove PodStore's access yourself on ${GOOGLE_ACCESS}. The [privacy policy](/privacy#google) also covers the Merchant Center connection.`,
        "Disconnecting a service, or closing your account, doesn't delete what that service holds in your own account with it. Ask the service for that.",
      ] },
      { heading: "Facebook and Meta", paragraphs: [
        "This site has no Facebook login, and we don't receive personal information about you from Facebook or Meta. We use Meta's tools to read public advertising data for product research. If you think we hold anything about you from Meta, email us and we'll check and delete it.",
      ] },
      { heading: "What happens next", paragraphs: [
        "We'll reply within 2 business days, and confirm by email once it's done, usually within 30 days.",
        "We may keep a minimal record of a payment where tax or accounting law requires it, and only for as long as it requires. Stripe keeps its own payment records under its privacy policy.",
      ] },
    ],
  },
};
