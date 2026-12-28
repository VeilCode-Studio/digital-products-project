import { HttpError } from "./http";

/** Postgres and PostgREST for "that table, column or function isn't here": the only errors a database update fixes. */
const MISSING = /^(42P01|42703|42883|PGRST20[0245])$/;
const codeOf = (error: unknown) => String((error as { code?: unknown } | null)?.code ?? "");

/** Why the Short links page couldn't load, said to the owner. A cause that isn't known is said to be unknown. */
export function linksProblem(error: unknown): { title: string; detail: string } {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  if (MISSING.test(codeOf(cause)))
    return { title: "Short links need a database update.", detail: "PodStore's database is missing something this page reads. Reloading won't help: the platform owner needs to apply the latest update." };
  if (error instanceof HttpError && error.status === 404)
    return { title: "Something your links open was deleted.", detail: `PodStore answered "${error.message}" while working out where your links go. Restore it, or contact support to have the link moved to another page.` };
  if (error instanceof HttpError) return { title: "Your short links couldn't load.", detail: `${error.message} Reload this page in a moment.` };
  if (codeOf(cause) || (error instanceof Error && error.cause))
    return { title: "Your short links couldn't be read.", detail: "The database didn't answer this time. Reload this page in a moment." };
  return { title: "Your short links couldn't load.", detail: "PodStore hit an error it doesn't recognise, and it has been recorded. Reload this page, and contact support if it stays." };
}
