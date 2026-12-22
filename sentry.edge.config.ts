import * as Sentry from "@sentry/nextjs";
import { monitoring } from "@/lib/monitoring";

Sentry.init({ ...monitoring, tracePropagationTargets: [], strictTraceContinuation: true });
