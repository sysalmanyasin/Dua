import { ipHash } from './codes.ts';

export function corsHeaders(req: Request): Record<string, string> {
  const allowed = Deno.env.get('ALLOWED_ORIGIN') ?? '';
  const origin = req.headers.get('origin') ?? '';
  const ok = allowed !== '' && origin === allowed;
  // A disallowed origin gets no Access-Control-Allow-Origin at all. (Sending the text "null" would match requests from sandboxed
  // iframes and file:// pages, whose Origin is the string "null".)
  return {
    ...(ok ? { 'Access-Control-Allow-Origin': origin } : {}),
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}
export function json(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}
export function preflight(req: Request): Response | null {
  return req.method === 'OPTIONS' ? new Response(null, { status: 204, headers: corsHeaders(req) }) : null;
}
// Request bodies here are tiny (a PIN, a device event, a report). A cap stops an oversized body from being buffered in memory.
// The body is read as a stream and abandoned the moment it passes the limit; anything over it is treated like an unreadable body (null).
export const MAX_BODY_BYTES = 32 * 1024;
export async function readJson(req: Request, maxBytes: number = MAX_BODY_BYTES): Promise<Record<string, unknown> | null> {
  try {
    const declared = Number(req.headers.get('content-length') ?? '0');
    if (Number.isFinite(declared) && declared > maxBytes) return null;
    if (!req.body) return null;
    const reader = req.body.getReader();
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
    const body = JSON.parse(new TextDecoder().decode(all));
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
// cf-connecting-ip is set by the platform; x-forwarded-for is the fallback.
export function clientIp(req: Request): string {
  const edge = (req.headers.get('cf-connecting-ip') ?? '').trim();
  if (edge) return edge;
  return (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
}
export async function requestIpHash(req: Request): Promise<string> {
  return ipHash(clientIp(req), Deno.env.get('IP_HASH_SECRET') ?? 'unset');
}
export const staffDomain = (): string => Deno.env.get('STAFF_EMAIL_DOMAIN') ?? 'staff.dua.invalid';
export const pinPepper = (): string => Deno.env.get('PIN_PEPPER') ?? '';
export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
