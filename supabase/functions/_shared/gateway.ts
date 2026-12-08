// Helpers for ingest-candela-snapshot (Candela Gateway phase 1). Pure functions and stream handling, no database, so they are unit tested in Node.

// The token is 32 random bytes written as 64 lowercase hex characters, made on the gateway PC. Only its SHA-256 is stored (gw_devices).
export const TOKEN_RE = /^[0-9a-f]{64}$/;

// The snapshot is about 6.7 MB of JSON, about 1 MB gzipped. Generous caps; a body over either is refused without being buffered whole.
export const MAX_COMPRESSED_BYTES = 8 * 1024 * 1024;
export const MAX_JSON_BYTES = 40 * 1024 * 1024;
// Live mode only: a snapshot older than this, or more than 10 minutes in the future, is refused (a stale file must not overwrite newer data).
export const MAX_SNAPSHOT_AGE_MS = 3 * 60 * 60 * 1000;
export const MAX_CLOCK_SKEW_MS = 10 * 60 * 1000;

export type IngestMode = 'shadow' | 'live' | 'off';
// GATEWAY_INGEST_MODE is a Supabase function secret. Unset means shadow (nothing live is written). Anything unrecognised means off.
export function ingestMode(value: string | undefined | null): IngestMode {
  if (value === undefined || value === null || value.trim() === '') return 'shadow';
  const v = value.trim().toLowerCase();
  return v === 'shadow' || v === 'live' ? v : 'off';
}

export const SNAPSHOT_KEYS = [
  'products', 'paymentSummaryLast4Days', 'creditByCustomerLast4Days', 'strLast7Days', 'strLineItemsLast7Days',
] as const;

async function readCapped(stream: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array | null> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.byteLength; }
  return all;
}

export type BodyResult = { ok: true; doc: unknown } | { ok: false; status: number; error: string };

// Reads the request body (gzip or plain JSON), with a cap on the compressed size and on the decompressed size.
// Gzip is recognised by its first two bytes, not by a header, so it works whether or not a proxy already unpacked it.
export async function readSnapshotBody(req: Request): Promise<BodyResult> {
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > MAX_COMPRESSED_BYTES) return { ok: false, status: 413, error: 'body too large' };
  if (!req.body) return { ok: false, status: 400, error: 'empty body' };
  let raw: Uint8Array | null;
  try {
    raw = await readCapped(req.body, MAX_COMPRESSED_BYTES);
  } catch {
    return { ok: false, status: 400, error: 'unreadable body' };
  }
  if (raw === null) return { ok: false, status: 413, error: 'body too large' };
  if (raw.byteLength === 0) return { ok: false, status: 400, error: 'empty body' };
  let bytes: Uint8Array = raw;
  if (raw.byteLength >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) {
    try {
      const unpacked = await readCapped(new Blob([new Uint8Array(raw)]).stream().pipeThrough(new DecompressionStream('gzip')), MAX_JSON_BYTES);
      if (unpacked === null) return { ok: false, status: 413, error: 'body too large once unpacked' };
      bytes = unpacked;
    } catch {
      return { ok: false, status: 400, error: 'bad gzip' };
    }
  } else if (raw.byteLength > MAX_JSON_BYTES) {
    return { ok: false, status: 413, error: 'body too large' };
  }
  try {
    return { ok: true, doc: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { ok: false, status: 400, error: 'body is not valid JSON' };
  }
}

export type Envelope = { extractedAt: string | null; schemaVersion: number; rowCounts: Record<string, number> };
export type EnvelopeResult = { ok: true; envelope: Envelope } | { ok: false; error: string };

// The wrapper the gateway client adds around the five legacy keys (candela-gateway/Invoke-GatewayRun.ps1):
// source, schema_version, extracted_at_utc, completed, row_counts. A snapshot that is not marked complete, that lists counts
// different from what it holds, or that lacks one of the five arrays is refused.
export function checkSnapshotEnvelope(doc: unknown, nowMs: number, requireFresh: boolean): EnvelopeResult {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { ok: false, error: 'snapshot is not the expected object shape' };
  const d = doc as Record<string, unknown>;
  if (d.source !== 'candela-gateway') return { ok: false, error: 'snapshot source is not candela-gateway' };
  if (d.schema_version !== 1) return { ok: false, error: 'unsupported snapshot schema_version' };
  if (d.completed !== true) return { ok: false, error: 'snapshot is not marked completed' };
  for (const k of SNAPSHOT_KEYS) if (!Array.isArray(d[k])) return { ok: false, error: `snapshot is missing the ${k} array` };

  let extractedAt: string | null = null;
  if (typeof d.extracted_at_utc === 'string' && d.extracted_at_utc !== '') {
    const t = Date.parse(d.extracted_at_utc);
    if (Number.isNaN(t)) return { ok: false, error: 'extracted_at_utc is not a valid time' };
    if (requireFresh) {
      if (t > nowMs + MAX_CLOCK_SKEW_MS) return { ok: false, error: 'snapshot time is in the future' };
      if (nowMs - t > MAX_SNAPSHOT_AGE_MS) return { ok: false, error: 'snapshot is too old to apply' };
    }
    extractedAt = new Date(t).toISOString();
  } else if (requireFresh) {
    return { ok: false, error: 'extracted_at_utc is missing' };
  }

  const rowCounts: Record<string, number> = {};
  const rc = d.row_counts;
  if (rc !== undefined) {
    if (!rc || typeof rc !== 'object' || Array.isArray(rc)) return { ok: false, error: 'row_counts is not an object' };
    for (const k of SNAPSHOT_KEYS) {
      const n = (rc as Record<string, unknown>)[k];
      if (n !== undefined && n !== (d[k] as unknown[]).length) return { ok: false, error: `row_counts.${k} does not match the rows sent` };
    }
  }
  for (const k of SNAPSHOT_KEYS) rowCounts[k] = (d[k] as unknown[]).length;
  return { ok: true, envelope: { extractedAt, schemaVersion: 1, rowCounts } };
}
