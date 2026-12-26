// PodStore's own email addresses, in one place: moving to another domain means changing it here. The domain
// after "mail." must be verified with the email provider (Resend) first, or nothing will be delivered.
// Shops' marketing emails don't use these; they go out from each shop's own domain (lib/email-senders.ts).

const DOMAIN = "veilcode.studio";

/** Where PodStore's emails, such as receipts and sign-up confirmations, are sent from. */
export const ORDERS_EMAIL = `orders@mail.${DOMAIN}`;
/** Where people reach PodStore, and where replies go when a shop has no support email of its own. */
export const SUPPORT_EMAIL = `support@${DOMAIN}`;
