import "server-only";
import { send } from "@vercel/queue";
import { z } from "zod";
import { HttpError } from "../http";
import { startMockups, mockupResult } from "../printful";
import type { Mockup } from "../printful-shared";
import { getSupabase } from "../supabase";
import { requireApp } from "../workspace-apps";
import type { MockupInput } from "./printful";

export const PRINTFUL_MOCKUP_TOPIC = "printful-mockups";
const lifetime = 6 * 60 * 60 * 1000;
// Printful permits two mockup submissions per minute for new stores.
const submissionSpacing = 31;
const unlocked = "1970-01-01T00:00:00.000Z";
const jobs = () => getSupabase().from("printful_mockup_jobs");
const secondsUntil = (time: string) => Math.max(0, Math.ceil((Date.parse(time) - Date.now()) / 1000)) || 0;
const inSeconds = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();
const unavailable = () => new HttpError(503, "Could not read or save the Printful mockup job. Try again.", {
  error_code: "PRINTFUL_JOB_UNAVAILABLE", retryable: true,
});
const jobIdSchema = z.string().uuid();

type JobProblem = { error_code: string; message: string; retryable: boolean; retry_after_seconds?: number };
export type MockupJob = {
  id: string;
  store_id: string;
  input: MockupInput;
  status: "queued" | "processing" | "completed" | "failed";
  provider_task_id: number | null;
  mockups: Mockup[];
  problem: JobProblem | null;
  attempts: number;
  dispatched_at: string | null;
  next_attempt_at: string;
  lease_until: string;
  created_at: string;
};

async function dispatch(job: MockupJob) {
  if (job.dispatched_at || job.status !== "queued") return true;
  try {
    await send(PRINTFUL_MOCKUP_TOPIC, { jobId: job.id }, { idempotencyKey: job.id });
    await jobs().update({ dispatched_at: new Date().toISOString() }).eq("id", job.id);
    return true;
  } catch {
    return false;
  }
}

export async function enqueuePrintfulMockups(storeId: string, input: MockupInput) {
  const { data, error } = await jobs().insert({ store_id: storeId, input }).select("*").single();
  if (error || !data) throw unavailable();
  return { task: data.id, jobId: data.id, status: "queued", poll_after_seconds: await dispatch(data) ? 5 : 30 };
}

const expired = (): JobProblem => ({
  error_code: "PRINTFUL_MOCKUP_EXPIRED", message: "This mockup job expired. Start a new job.", retryable: false,
});

export async function getPrintfulMockupJob(storeId: string, id: string) {
  const { data: job, error } = await jobs().select("*").eq("id", id).eq("store_id", storeId).maybeSingle();
  if (error) throw unavailable();
  if (!job) throw new HttpError(404, "This mockup job was not found in this workspace.");
  if (Date.now() - Date.parse(job.created_at) > lifetime) return {
    jobId: id, status: "failed", mockups: [], problem: expired().message, error: expired(),
    catalogProductId: job.input.catalogProductId, technique: job.input.technique, placements: job.input.placements,
  };
  const dispatched = await dispatch(job);
  return {
    jobId: id, status: job.status, mockups: job.mockups, problem: job.problem?.message ?? null, error: job.problem,
    catalogProductId: job.input.catalogProductId, technique: job.input.technique, placements: job.input.placements,
    ...(job.status === "queued" || job.status === "processing"
      ? { poll_after_seconds: dispatched ? Math.max(5, secondsUntil(job.next_attempt_at)) : 30 } : {}),
  };
}

export class RetryMockup extends Error {
  constructor(readonly afterSeconds: number) { super("Retry Printful mockups later."); }
}

async function saveJob(job: MockupJob, changes: Partial<MockupJob>) {
  const { data, error } = await jobs().update(changes).eq("id", job.id).eq("lease_until", job.lease_until)
    .select("id").maybeSingle();
  if (error || !data) throw unavailable();
}

export async function processPrintfulMockup(message: unknown) {
  const input = z.object({ jobId: jobIdSchema }).safeParse(message);
  if (!input.success) return;
  const id = input.data.jobId;
  const { data: job, error } = await jobs().select("*").eq("id", id).maybeSingle();
  if (error) throw unavailable();
  if (!job || job.status === "completed" || job.status === "failed") return;
  const pending = Math.max(secondsUntil(job.next_attempt_at), secondsUntil(job.lease_until));
  if (pending) throw new RetryMockup(pending);
  const lease = inSeconds(120);
  const claimed = await jobs().update({ lease_until: lease }).eq("id", id)
    .eq("lease_until", job.lease_until).eq("status", job.status).select("*").maybeSingle();
  if (claimed.error) throw unavailable();
  if (!claimed.data) throw new RetryMockup(10);
  const work = claimed.data;
  if (Date.now() - Date.parse(work.created_at) > lifetime) {
    await saveJob(work, { status: "failed", problem: expired(), lease_until: unlocked });
    return;
  }
  const connections = getSupabase().from("printful_connections");
  let changes: Partial<MockupJob>;
  let delay = 0;
  try {
    await requireApp(work.store_id, "printful");
    if (work.provider_task_id === null) {
      const connection = await connections.select("mockup_available_at").eq("store_id", work.store_id).maybeSingle();
      if (connection.error) throw unavailable();
      const cooldown = secondsUntil(connection.data?.mockup_available_at ?? "");
      if (cooldown) throw new RetryMockup(cooldown);
      const reserved = await connections.update({ mockup_available_at: inSeconds(submissionSpacing) }).eq("store_id", work.store_id);
      if (reserved.error) throw unavailable();
      const { taskId } = await startMockups(work.store_id, work.input);
      changes = { status: "processing", provider_task_id: taskId, attempts: 0, problem: null };
      delay = 8;
      const paced = await connections.update({ mockup_available_at: inSeconds(submissionSpacing) }).eq("store_id", work.store_id);
      if (paced.error) console.error("Could not extend Printful mockup spacing", paced.error.code);
    } else {
      const result = await mockupResult(work.store_id, work.provider_task_id);
      if (result.mockups.length && result.status === "completed") {
        changes = { status: "completed", mockups: result.mockups, problem: null };
      } else if (["pending", "processing", "in_progress", "queued"].includes(result.status)) {
        changes = { status: "processing", attempts: 0, problem: null };
        delay = 12;
      } else {
        changes = { status: "failed", problem: {
          error_code: "PRINTFUL_MOCKUP_FAILED", message: result.problem ?? "Printful did not produce mockups. Check the artwork and placement, then start a new job.", retryable: false,
        } };
      }
    }
  } catch (cause) {
    if (cause instanceof RetryMockup) {
      changes = {};
      delay = cause.afterSeconds;
    } else {
      const known = cause instanceof HttpError ? cause : null;
      const attempts = work.attempts + 1;
      const retryable = (known?.details?.retryable ?? (!known || known.status >= 500 || known.status === 429)) === true;
      const upstreamDelay = known?.details?.retry_after_seconds;
      delay = retryable ? Math.max(Math.min(300, 10 * 2 ** Math.min(attempts, 5)),
        typeof upstreamDelay === "number" ? Math.min(upstreamDelay, lifetime / 1000) : 0) : 0;
      changes = { attempts, status: delay ? work.status : "failed", problem: {
        error_code: String(known?.details?.error_code ?? (retryable ? "PRINTFUL_UNAVAILABLE" : "PRINTFUL_MOCKUP_FAILED")),
        message: known?.message ?? "The mockup worker could not reach Printful.",
        retryable,
        ...(delay ? { retry_after_seconds: delay } : {}),
      } };
      if (known?.status === 429 && work.provider_task_id === null) {
        const cooldown = await connections.update({ mockup_available_at: inSeconds(delay) }).eq("store_id", work.store_id);
        if (cooldown.error) console.error("Could not persist the Printful mockup cooldown", cooldown.error.code);
      }
    }
  }
  await saveJob(work, { ...changes, next_attempt_at: inSeconds(delay), lease_until: unlocked });
  if (delay) throw new RetryMockup(delay);
}

export async function cleanupPrintfulMockupJobs() {
  const { error } = await jobs().delete().lt("created_at", new Date(Date.now() - 7 * 86400_000).toISOString());
  if (error) throw unavailable();
}
