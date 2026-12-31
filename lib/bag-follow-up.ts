import "server-only";
import { randomUUID } from "node:crypto";
import { getSupabase } from "./supabase";
import { findAutomation, ordersFrom } from "./email-automations";
import { findSender, senderReady } from "./email-senders";
import { marketingState } from "./ses";
import { appInstalled } from "./workspace-apps";
import { ownStorefront } from "./shop-identity";
import { subscribeNewsletter, type Subscriber } from "./subscribers";
import { STORE_UUID } from "./storefront-paths";
import type { Checkout } from "./catalog.types";
import type { EmailAutomation, EmailEnrolment, SeriesKey } from "./email-automations-shared";

// Agreeing to emails in the bag, and the unfinished-checkout series. Under the bag's email box a shopper can also tick "email me about new products
// and offers", while any series that writes to buyers is on. Only then, once they have confirmed that address, does
// the unfinished-checkout series start for the bag they left; the others find them once they are due.
// Each bag has one follow-up to give: `checkouts.reminder_sent_at` is claimed by the plain reminder
// (lib/bag-reminders.ts) or by this series, whichever has it first, so nobody ever gets both.

export const BAG_CONSENT = "Also email me about new products and offers. Unsubscribe any time.";
const HOUR = 3_600_000;
/** Someone whose last series ended this recently gets the plain reminder instead of starting over. */
const REST_DAYS = 7;

/** The shop's unfinished-checkout series, when it is on and able to send. */
async function runningSeries(storeId: string, storefrontId: string | null, series: SeriesKey = "checkout"): Promise<EmailAutomation | null> {
  const automation = await findAutomation(storeId, storefrontId, series);
  if (!automation?.enabled) return null;
  const [installed, sender, state] = await Promise.all([appInstalled(storeId, "email_automations"), findSender(storeId, storefrontId), marketingState()]);
  return installed && senderReady(sender) && state.state === "live" ? automation : null;
}

/** The series that write to buyers, who mostly have nowhere else to agree. A welcome series has its own sign-up forms. */
const FOR_BUYERS: SeriesKey[] = ["checkout", "purchase", "win_back"];
/** Whether the bag offers the box at all: it promises emails, so it stays away while none would come. */
export async function bagSeriesOn(storeId: unknown, storefrontId: unknown): Promise<boolean> {
  if (typeof storeId !== "string" || !STORE_UUID.test(storeId)) return false;
  const shop = await ownStorefront(storefrontId, storeId);
  return !!shop && (await Promise.all(FOR_BUYERS.map((series) => runningSeries(storeId, shop, series)))).some(Boolean);
}

async function agreed(subscriberId: string, storefrontId: string) {
  const { data, error } = await getSupabase().rpc("email_agreed_since", { p_subscriber_id: subscriberId, p_storefront_id: storefrontId });
  if (error) throw new Error("Could not read a sign-up");
  return !!data;
}
const findPerson = async (storeId: string, email: string) => {
  const { data, error } = await getSupabase().from("subscribers").select("*").eq("store_id", storeId).eq("email", email.toLowerCase()).maybeSingle();
  if (error) throw new Error("Could not read a sign-up");
  return data as Subscriber | null;
};
async function claimBag(checkoutId: string) {
  const { data, error } = await getSupabase().from("checkouts").update({ reminder_sent_at: new Date().toISOString() }).eq("id", checkoutId).is("reminder_sent_at", null).select("id").maybeSingle();
  if (error) throw new Error("Could not claim a bag");
  return !!data;
}
const releaseBag = (checkoutId: string) => getSupabase().from("checkouts").update({ reminder_sent_at: null }).eq("id", checkoutId);

/** Starts the series for one bag, or moves a series already under way on to it. False leaves the bag to the plain reminder. */
async function startBag(checkout: Checkout, person: Pick<Subscriber, "id" | "email">): Promise<boolean> {
  const db = getSupabase(), storefrontId = checkout.cart_snapshot?.storefrontId;
  if (!storefrontId) return false;
  const automation = await runningSeries(checkout.store_id, storefrontId);
  if (!automation || !(await agreed(person.id, storefrontId))) return false;
  if ((await ordersFrom(automation, person.email, checkout.created_at)).length) return false;
  const { data, error } = await db.from("email_enrolments").select("*").eq("automation_id", automation.id).eq("subscriber_id", person.id).order("created_at", { ascending: false }).limit(20);
  if (error) throw new Error("Could not read a series");
  const before = (data ?? []) as EmailEnrolment[], active = before.find((e) => e.status === "active");
  if (active?.occurrence === checkout.id) return true;
  if (!active && before[0] && Date.now() - Date.parse(before[0].created_at) < REST_DAYS * 24 * HOUR) return false;
  if (!(await claimBag(checkout.id))) return false;
  const now = new Date().toISOString();
  let failed;
  if (active) {
    const { data: sent } = await db.from("email_sends").select("id").eq("enrolment_id", active.id).limit(1);
    // Nothing sent yet: the clock starts again from the bag they have just left.
    failed = (await db.from("email_enrolments").update({ occurrence: checkout.id, next_send_at: now, ...(sent?.length ? {} : { created_at: checkout.created_at }) }).eq("id", active.id).eq("status", "active")).error;
  } else {
    failed = (await db.from("email_enrolments").insert({
      id: randomUUID(), store_id: checkout.store_id, automation_id: automation.id, subscriber_id: person.id, status: "active", occurrence: checkout.id, next_send_at: now, created_at: checkout.created_at,
    })).error;
  }
  if (failed && failed.code !== "23505") { await releaseBag(checkout.id); throw new Error("Could not start a series"); }
  return true;
}

/**
 * The box was ticked at checkout. Signs the address up the usual way (a new one is asked to confirm by email) and,
 * for someone already on this shop's list, starts the series. Runs after the shopper has gone to pay and never throws.
 */
export async function askedInBag(storeId: unknown, storefrontId: unknown, checkoutId: unknown, email: string) {
  try {
    if (typeof storeId !== "string" || typeof checkoutId !== "string" || !STORE_UUID.test(checkoutId)) return;
    const shop = await ownStorefront(storefrontId, storeId);
    if (!shop) return;
    const { data, error } = await getSupabase().from("checkouts").update({ marketing_asked_at: new Date().toISOString() })
      .eq("id", checkoutId).eq("store_id", storeId).eq("reminder_email", email).not("cart_snapshot", "is", null).select("*").maybeSingle();
    if (error) throw new Error("Could not save the choice");
    const checkout = data as Checkout | null;
    if (!checkout || checkout.cart_snapshot?.storefrontId !== shop) return;
    await subscribeNewsletter({ email, storefrontId: shop }, storeId, "bag");
    const person = await findPerson(storeId, email);
    if (person) await startBag(checkout, person);
  } catch (error) { console.error("Bag sign-up failed", error instanceof Error ? error.message.slice(0, 160) : ""); }
}

/** They have just confirmed: starts the series for the bag they left in the last day, if there is one. Never throws. */
export async function startWaitingBags(storeId: string, storefrontId: string | null, subscriberId: string) {
  try {
    if (!storefrontId) return;
    const db = getSupabase();
    const { data: found } = await db.from("subscribers").select("*").eq("id", subscriberId).maybeSingle();
    const person = found as Subscriber | null;
    if (!person) return;
    const { data, error } = await db.from("checkouts").select("*").eq("store_id", storeId).eq("reminder_email", person.email).is("reminder_sent_at", null)
      .gte("marketing_asked_at", new Date(Date.now() - 24 * HOUR).toISOString()).order("created_at", { ascending: false }).limit(10);
    if (error) throw new Error("Could not read bags");
    const bag = ((data ?? []) as Checkout[]).find((row) => row.cart_snapshot?.storefrontId === storefrontId);
    if (bag) await startBag(bag, person);
  } catch (error) { console.error("Could not start an unfinished-checkout series", error instanceof Error ? error.message.slice(0, 160) : ""); }
}

/** A bag opened from one of these emails and taken to checkout again: the series follows the new checkout, so paying for it stops the emails whatever address they pay with. */
export async function continueBag(from: unknown, to: unknown, storeId: unknown) {
  if (typeof from !== "string" || typeof to !== "string" || typeof storeId !== "string" || from === to || ![from, to, storeId].every((id) => STORE_UUID.test(id))) return;
  try {
    const db = getSupabase();
    const { data } = await db.from("email_enrolments").select("*").eq("store_id", storeId).eq("occurrence", from).eq("status", "active").limit(1).maybeSingle();
    const enrolment = data as EmailEnrolment | null;
    if (!enrolment || !(await claimBag(to))) return;
    const { error } = await db.from("email_enrolments").update({ occurrence: to }).eq("id", enrolment.id).eq("status", "active");
    if (error) await releaseBag(to);
  } catch (error) { console.error("Could not follow a bag", error instanceof Error ? error.message.slice(0, 160) : ""); }
}

/**
 * Whether an expired bag should still get the plain reminder. Not when they have since bought from this shop, and
 * not while the series is writing to them. A series that has sent nothing and can no longer send hands the bag back.
 */
export async function reminderStillDue(checkout: Checkout): Promise<boolean> {
  const email = checkout.reminder_email, storefrontId = checkout.cart_snapshot?.storefrontId ?? null;
  if (!email) return false;
  if ((await ordersFrom({ store_id: checkout.store_id, storefront_id: storefrontId }, email, checkout.created_at)).length) return false;
  const automation = await findAutomation(checkout.store_id, storefrontId, "checkout");
  const person = automation ? await findPerson(checkout.store_id, email) : null;
  if (!automation || !person) return !checkout.reminder_sent_at;
  const db = getSupabase();
  const { data, error } = await db.from("email_enrolments").select("*").eq("automation_id", automation.id).eq("subscriber_id", person.id).eq("status", "active").limit(1).maybeSingle();
  if (error) throw new Error("Could not read a series");
  const active = data as EmailEnrolment | null;
  if (!active) return !checkout.reminder_sent_at;
  if (await runningSeries(checkout.store_id, storefrontId)) return false;
  const { data: sent } = await db.from("email_sends").select("id").eq("enrolment_id", active.id).limit(1);
  if (sent?.length) return false;
  const stopped = await db.from("email_enrolments").update({ status: "stopped", stop_reason: "reminder", claimed_until: null }).eq("id", active.id).eq("status", "active");
  if (stopped.error) throw new Error("Could not stop a series");
  if (active.occurrence === checkout.id && checkout.reminder_sent_at) { await releaseBag(checkout.id); return true; }
  return !checkout.reminder_sent_at;
}
