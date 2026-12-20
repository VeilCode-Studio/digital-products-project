import "server-only";
import { getSupabase } from "./supabase";
import { arrivalFromCookie } from "./arrival";

/** Copies the shopper's arrival (lib/arrival.ts) onto a new checkout. Attribution never blocks a sale. */
export async function tagCheckoutArrival(checkoutId: unknown, cookieHeader: string | null) {
  const arrival = arrivalFromCookie(cookieHeader);
  if (!arrival || typeof checkoutId !== "string") return;
  try {
    await getSupabase().from("checkouts").update({ arrival }).eq("id", checkoutId).is("arrival", null);
  } catch (error) {
    console.error("Arrival not recorded", error instanceof Error ? error.message.slice(0, 200) : "");
  }
}
