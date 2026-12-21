import {
  requireFeature,
  requireCatalogFeature,
  featureEnabled,
} from "../platform-features";
import { getCatalogProduct } from "../catalog";
import "server-only";
import { lookup } from "node:dns/promises";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { BlockList, isIP } from "node:net";
import { Agent, fetch as fetchFrom } from "undici";
import { getSupabase } from "../supabase";
import { HttpError } from "../http";
import type { McpUpload } from "../database.types";

// Files an assistant hands the studio: a link the server downloads (CJ photos, ChatGPT's file links),
// or bytes sent in base64 pieces by assistants that can read a file themselves.

const MAX_REDIRECTS = 3;
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
const PART_CHARS = 1_000_000;

// Addresses a download must never reach. IPv4: private, loopback, link-local, carrier NAT, benchmark,
// documentation, multicast and reserved ranges. IPv6: anything outside global unicast (2000::/3), which
// covers loopback, link-local, unique-local and every form that embeds an IPv4 address (::ffff:…,
// 64:ff9b::…), plus Teredo, 6to4 and documentation ranges inside it. Checks use parsed addresses, so
// no way of writing an address (hex, compressed, mapped) gets past them.
const BLOCKED_V4 = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) BLOCKED_V4.addSubnet(network, prefix, "ipv4");
const GLOBAL_V6 = new BlockList();
GLOBAL_V6.addSubnet("2000::", 3, "ipv6");
const BLOCKED_V6 = new BlockList();
for (const [network, prefix] of [["2001::", 32], ["2001:db8::", 32], ["2001:10::", 28], ["2001:20::", 28], ["2002::", 16]] as const)
  BLOCKED_V6.addSubnet(network, prefix, "ipv6");

/** True for any address a download must never reach, and for anything that isn't an IP address. */
export function privateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return BLOCKED_V4.check(address, "ipv4");
  if (family === 6) return !GLOBAL_V6.check(address, "ipv6") || BLOCKED_V6.check(address, "ipv6");
  return true;
}

type LookupCallback = (error: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/**
 * The DNS lookup every download connects through. It resolves the name once, refuses it if any answer is
 * private, and hands the connection exactly the addresses it checked, so a name that answers differently
 * a moment later (DNS rebinding) can't steer the request somewhere internal.
 */
export function publicLookup(hostname: string, options: { all?: boolean; family?: number | string }, callback: LookupCallback) {
  const family = options.family === 6 || options.family === "IPv6" ? 6 : options.family === 4 || options.family === "IPv4" ? 4 : 0;
  dnsLookup(hostname, { all: true, family }, (error, addresses) => {
    if (error) return callback(error, []);
    if (!addresses.length || addresses.some((entry) => privateAddress(entry.address)))
      return callback(Object.assign(new Error("Refusing a private address"), { code: "EPRIVATEADDRESS" }), []);
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

/** Downloads connect only through publicLookup. */
const downloads = new Agent({ connect: { lookup: publicLookup, timeout: 10_000 } });

async function assertPublicUrl(raw: string) {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError(400, "That isn't a valid link.");
  }
  if (url.protocol !== "https:" || url.username || url.password)
    throw new HttpError(400, "Only https:// links can be imported.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  )
    throw new HttpError(400, "That link points to a private address.");
  const addresses = isIP(host)
    ? [host]
    : (await lookup(host, { all: true }).catch(() => [])).map(
        (entry) => entry.address,
      );
  if (!addresses.length)
    throw new HttpError(400, "Couldn't find that link's server.");
  if (addresses.some(privateAddress))
    throw new HttpError(400, "That link points to a private address.");
  return url;
}

/**
 * Downloads a public https file, following up to 3 redirects (each checked) and stopping at the size limit.
 * Every connection, including each redirect's, goes through publicLookup, so it reaches only a checked public address.
 */
export async function downloadFile(link: string, maxBytes = MAX_FILE_BYTES) {
  let url = await assertPublicUrl(link);
  for (let hop = 0; ; hop++) {
    let response: Response;
    try {
      response = (await fetchFrom(url, {
        redirect: "manual",
        dispatcher: downloads,
        signal: AbortSignal.timeout(20_000),
        headers: { "User-Agent": "PodStore/1.0 (+media import)" },
      })) as unknown as Response;
    } catch {
      throw new HttpError(
        502,
        "Couldn't download that file. Check the link and try again.",
      );
    }
    if (response.status >= 300 && response.status < 400) {
      const next = response.headers.get("location");
      if (!next || hop >= MAX_REDIRECTS)
        throw new HttpError(502, "That link redirected too many times.");
      url = await assertPublicUrl(new URL(next, url).toString());
      continue;
    }
    if (!response.ok || !response.body)
      throw new HttpError(
        502,
        `The link returned an error (${response.status}).`,
        {
          error_code: "FILE_SOURCE_UNAVAILABLE",
          retryable: response.status >= 500 || response.status === 429 || response.status === 408,
        },
      );
    if (Number(response.headers.get("content-length")) > maxBytes)
      throw new HttpError(400, "That file is too large.");
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new HttpError(400, "That file is too large.");
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    const name =
      decodeURIComponent(url.pathname.split("/").pop() ?? "").slice(0, 200) ||
      "file";
    return {
      bytes,
      name,
      contentType: response.headers.get("content-type") ?? "",
    };
  }
}

export function decodeBase64(data: string) {
  const clean = data.replace(/^data:[^;,]+;base64,/, "").replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/_-]*={0,2}$/.test(clean))
    throw new HttpError(400, "That isn't valid base64.");
  return new Uint8Array(
    Buffer.from(clean.replace(/-/g, "+").replace(/_/g, "/"), "base64"),
  );
}

// â”€â”€ Uploads in pieces â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export async function startUpload(
  connectionId: string,
  productId: string | null,
  filename: string,
  size: number,
) {
  await requireFeature("assistants");
  if (!productId) await requireFeature("storefronts");
  const name =
    filename
      .replace(/[^\w.\- ]+/g, "")
      .trim()
      .slice(0, 200) || "file";
  if (!Number.isSafeInteger(size) || size < 1 || size > MAX_FILE_BYTES)
    throw new HttpError(400, "Uploads can be up to 25 MB.");
  const { data, error } = await getSupabase()
    .from("mcp_uploads")
    .insert({
      connection_id: connectionId,
      product_id: productId,
      filename: name,
      size,
      parts: [],
      received: 0,
    })
    .select("id")
    .single();
  if (error || !data) throw new HttpError(500, "Could not start the upload.");
  return {
    uploadId: (data as { id: string }).id,
    maxPartCharacters: PART_CHARS,
  };
}

async function loadUpload(connectionId: string, uploadId: string) {
  await requireFeature("assistants");
  if (!/^[0-9a-f-]{36}$/i.test(uploadId))
    throw new HttpError(404, "That upload wasn't found.");
  const { data } = await getSupabase()
    .from("mcp_uploads")
    .select("*")
    .eq("id", uploadId)
    .eq("connection_id", connectionId)
    .maybeSingle();
  const upload = data as McpUpload | null;
  if (!upload)
    throw new HttpError(404, "That upload wasn't found. Start a new one.");
  if (!upload.product_id) await requireFeature("storefronts");
  else if (!(await featureEnabled("storefronts"))) {
    const { data: connection } = await getSupabase()
      .from("mcp_connections")
      .select("store_id")
      .eq("id", connectionId)
      .maybeSingle();
    if (!connection) throw new HttpError(404, "Connection not found.");
    const product = await getCatalogProduct(
      upload.product_id,
      connection.store_id,
    );
    await requireCatalogFeature(product?.storefront_id);
  }
  if (Date.parse(upload.created_at) < Date.now() - 3600_000)
    throw new HttpError(410, "That upload expired. Start a new one.");
  return upload;
}

/** Adds the next piece. Pieces must arrive in order; resending the last piece is harmless. */
export async function appendUpload(
  connectionId: string,
  uploadId: string,
  index: number,
  data: string,
) {
  const upload = await loadUpload(connectionId, uploadId);
  if (typeof data !== "string" || !data || data.length > PART_CHARS)
    throw new HttpError(
      400,
      `Send pieces of up to ${PART_CHARS.toLocaleString("en-US")} base64 characters.`,
    );
  if (data.replace(/\s+/g, "").length % 4 !== 0)
    throw new HttpError(
      400,
      "Each piece must be a whole number of 4-character base64 groups. Split the base64 text at multiples of 4.",
    );
  if (index === upload.parts.length - 1 && upload.parts[index] === data)
    return { received: upload.received, parts: upload.parts.length };
  if (index !== upload.parts.length)
    throw new HttpError(409, `Send piece ${upload.parts.length} next.`);
  const bytes = decodeBase64(data).length;
  if (upload.received + bytes > upload.size)
    throw new HttpError(400, "More data arrived than the upload's size.");
  const { error } = await getSupabase()
    .from("mcp_uploads")
    .update({
      parts: [...upload.parts, data],
      received: upload.received + bytes,
    })
    .eq("id", upload.id)
    .eq("received", upload.received);
  if (error)
    throw new HttpError(500, "Could not save that piece. Send it again.");
  return { received: upload.received + bytes, parts: upload.parts.length + 1 };
}

/** Joins the pieces, removes the upload, and returns the file. */
export async function finishUpload(connectionId: string, uploadId: string) {
  const upload = await loadUpload(connectionId, uploadId);
  const bytes = decodeBase64(upload.parts.join(""));
  if (bytes.length !== upload.size)
    throw new HttpError(
      400,
      `The upload is incomplete: ${bytes.length.toLocaleString("en-US")} of ${upload.size.toLocaleString("en-US")} bytes arrived.`,
    );
  await getSupabase().from("mcp_uploads").delete().eq("id", upload.id);
  return { bytes, productId: upload.product_id, filename: upload.filename };
}
