import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

// Encrypts third-party tokens before they're stored (AES-256-GCM). The key is derived from a server secret
// with HKDF, one key per purpose, so a copy of the database alone never reveals a merchant's tokens.
// Replacing the secret makes stored values unreadable: the owner then connects the service again.

const PREFIX = "v1.";

function key(secret: string, purpose: string) {
  return Buffer.from(hkdfSync("sha256", secret, "podstore-secret-box", purpose, 32));
}

export function seal(value: string, secret: string, purpose: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(secret, purpose), iv);
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

/** The original value, or null when it was sealed with another secret or changed. */
export function open(sealed: string, secret: string, purpose: string): string | null {
  if (!sealed.startsWith(PREFIX)) return null;
  try {
    const raw = Buffer.from(sealed.slice(PREFIX.length), "base64url");
    if (raw.length < 29) return null;
    const decipher = createDecipheriv("aes-256-gcm", key(secret, purpose), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
