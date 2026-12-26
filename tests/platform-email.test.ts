import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { ORDERS_EMAIL, SUPPORT_EMAIL } from "../lib/platform-email";

it("keeps PodStore's email addresses in one file, so changing domain is one edit", () => {
  const written = ["app", "components", "lib"].flatMap((folder) => (readdirSync(folder, { recursive: true }) as string[]).map((file) => join(folder, file)))
    .filter((file) => /\.tsx?$/.test(file) && !file.endsWith("platform-email.ts"))
    .filter((file) => { const text = readFileSync(file, "utf8"); return text.includes(ORDERS_EMAIL) || text.includes(SUPPORT_EMAIL); });
  expect(written).toEqual([]);
});
