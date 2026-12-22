import { apiError } from "@/lib/http";
export async function GET() {
  console.error("Setup check: log line for test.person@example.com", { url: "/api/download?token=SECRETTOKEN" });
  return apiError(new Error("Setup check: route error for test.person@example.com"));
}
