// The home-screen widget asks for today's sale with a per-device secret (never the web login; see migration 1401).
// Pure helpers so they are unit tested in Node. The secret is 64 hex characters made by the database; only its SHA-256 is stored.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SECRET = /^[0-9a-f]{64}$/;

export function parseWidgetRequest(body: Record<string, unknown> | null): { deviceId: string; secret: string } | null {
  const id = body?.device_id;
  const secret = body?.secret;
  if (typeof id !== 'string' || !UUID.test(id) || typeof secret !== 'string' || !SECRET.test(secret)) return null;
  return { deviceId: id.toLowerCase(), secret };
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ───────── Windows desktop widget (migration 1701) ─────────
// Two requests share one public endpoint (widget-summary): "pair" trades a one-time code for a token, "summary" reads the three figures.
// The token is 64 hex characters made by the database; the code is 12 hex characters shown to the owner as XXXX-XXXX-XXXX.
export type WinWidgetRequest =
  | { action: 'pair'; code: string }
  | { action: 'summary'; deviceId: string; token: string };

export function parseWinWidgetRequest(body: Record<string, unknown> | null): WinWidgetRequest | null {
  if (body?.action === 'pair') {
    const raw = body.code;
    if (typeof raw !== 'string' || raw.length > 20) return null;
    const code = raw.replace(/[\s-]/g, '').toUpperCase();
    return /^[0-9A-F]{12}$/.test(code) ? { action: 'pair', code } : null;
  }
  if (body?.action === 'summary') {
    const id = body.device_id;
    const token = body.token;
    if (typeof id !== 'string' || !UUID.test(id) || typeof token !== 'string' || !SECRET.test(token)) return null;
    return { action: 'summary', deviceId: id.toLowerCase(), token };
  }
  return null;
}
