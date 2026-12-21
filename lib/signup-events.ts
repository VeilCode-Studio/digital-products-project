import "server-only";
import { getSupabase } from "./supabase";

export type SignupEvent = "started" | "submitted" | "verified" | "dashboard";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const visitorId = (value: unknown) => (typeof value === "string" && UUID.test(value) ? value : undefined);

/** Counting must never get in the way of signing up: a repeat or a failed write is simply ignored. */
export async function recordSignupEvent(event: SignupEvent, who: { visitor?: string; userId?: string; method?: "email" | "google" }) {
  try {
    await getSupabase().from("signup_events").insert({ event, visitor: who.visitor ?? null, user_id: who.userId ?? null, method: who.method ?? null });
  } catch { /* measurement only */ }
}

export type SignupFunnel = { started: number; submitted: number; verified: number; dashboard: number; google: number };

/** New accounts over the period. The dashboard step only counts people who also verified in it. */
export async function signupFunnel(days = 30, now = new Date()): Promise<SignupFunnel> {
  const since = new Date(now.getTime() - days * 86_400_000).toISOString();
  const rows: { event: SignupEvent; visitor: string | null; user_id: string | null; method: string | null }[] = [];
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await getSupabase().from("signup_events").select("event,visitor,user_id,method")
      .gte("created_at", since).order("created_at", { ascending: true }).range(from, from + 999);
    if (error) throw new Error("Signup numbers are unavailable.");
    rows.push(...(data as typeof rows));
    if (data.length < 1000) break;
  }
  const of = (event: SignupEvent) => rows.filter((r) => r.event === event);
  const verified = new Set(of("verified").map((r) => r.user_id));
  return {
    started: of("started").length,
    submitted: of("submitted").length,
    verified: verified.size,
    dashboard: of("dashboard").filter((r) => verified.has(r.user_id)).length,
    google: of("verified").filter((r) => r.method === "google").length,
  };
}
