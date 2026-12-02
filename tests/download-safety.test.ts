import { describe, expect, it, vi } from "vitest";

const answers = vi.hoisted(() => ({ current: [] as { address: string; family: number }[] }));
vi.mock("node:dns", async (original) => ({
  ...(await original<typeof import("node:dns")>()),
  lookup: (_host: string, _options: unknown, callback: (error: Error | null, addresses: { address: string; family: number }[]) => void) =>
    callback(null, answers.current),
}));

import { privateAddress, publicLookup } from "../lib/mcp/files";

function resolve(all: boolean) {
  return new Promise<{ error: NodeJS.ErrnoException | null; address: unknown; family?: number }>((done) =>
    publicLookup("files.example", { all }, (error, address, family) => done({ error, address, family })));
}

describe("download address checks", () => {
  it("refuses every way of writing a private address", () => {
    for (const address of [
      "127.0.0.1", "10.1.2.3", "192.168.0.10", "172.20.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "198.18.0.1",
      "192.0.2.5", "203.0.113.9", "224.0.0.1", "255.255.255.255",
      "::1", "::", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe", "64:ff9b::7f00:1",
      "2002:7f00:1::", "2001:0:4136:e378::1", "2001:db8::1", "not-an-ip",
    ]) expect(privateAddress(address), address).toBe(true);
    for (const address of ["8.8.8.8", "104.16.1.1", "2606:4700::1111", "2a00:1450:4001:80b::200e"])
      expect(privateAddress(address), address).toBe(false);
  });

  it("connects only to the public addresses it checked", async () => {
    answers.current = [{ address: "104.16.1.1", family: 4 }, { address: "2606:4700::1111", family: 6 }];
    expect(await resolve(false)).toEqual({ error: null, address: "104.16.1.1", family: 4 });
    expect((await resolve(true)).address).toEqual(answers.current);
  });

  it("refuses a name if any answer is private, so DNS rebinding can't pick an internal one", async () => {
    answers.current = [{ address: "104.16.1.1", family: 4 }, { address: "10.0.0.5", family: 4 }];
    expect((await resolve(false)).error?.code).toBe("EPRIVATEADDRESS");
    answers.current = [{ address: "::ffff:7f00:1", family: 6 }];
    expect((await resolve(true)).error?.code).toBe("EPRIVATEADDRESS");
    answers.current = [];
    expect((await resolve(false)).error?.code).toBe("EPRIVATEADDRESS");
  });
});
