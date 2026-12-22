import { handleCallback } from "@vercel/queue";
import { processPrintfulMockup, RetryMockup } from "@/lib/mcp/printful-jobs";

export const runtime = "nodejs";
export const maxDuration = 90;

export const POST = handleCallback(processPrintfulMockup, {
  retry: (error, metadata) => ({
    afterSeconds: error instanceof RetryMockup
      ? error.afterSeconds
      : Math.min(300, 10 * 2 ** Math.min(5, metadata.deliveryCount)),
  }),
});
