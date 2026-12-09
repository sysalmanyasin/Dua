// Candela Gateway, phase 2: the gateway PC asks for work and hands back results. Outbound HTTPS from SERVER16 only.
// Who may call: a device holding a token (x-gateway-token), checked exactly as ingest-candela-snapshot does. No user JWT.
//   {"action":"claim"}                                     -> {"job": null | {id, query_id, params, row_cap, schema_version}}
//   {"action":"submit","id","rows","extracted_at_utc"}     -> {"accepted": bool}
//   {"action":"submit","id","error"}                       -> {"accepted": bool}
// The database decides everything else (switch, lease, caps): migration 1503. Every call also counts as a heartbeat (gw_auth_device).
import { serviceClient } from '../_shared/clients.ts';
import { json, preflight } from '../_shared/http.ts';
import { sha256Hex } from '../_shared/widget.ts';
import { readSnapshotBody, TOKEN_RE } from '../_shared/gateway.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== 'POST') return json(req, 405, { error: 'method' });
  const token = req.headers.get('x-gateway-token') ?? '';
  if (!TOKEN_RE.test(token)) return json(req, 401, { error: 'auth' });

  try {
    const db = serviceClient();
    const auth = await db.rpc('gw_auth_device', { p_token_hash: await sha256Hex(token) });
    if (auth.error) return json(req, 500, { error: 'failed' });
    if (typeof auth.data !== 'string' || auth.data === '') return json(req, 401, { error: 'auth' });
    const device = auth.data;

    const body = await readSnapshotBody(req);
    if (!body.ok) return json(req, body.status, { error: body.error });
    const doc = (body.doc ?? {}) as Record<string, unknown>;

    if (doc.action === 'claim') {
      const { data, error } = await db.rpc('gw_request_claim', { p_device: device });
      if (error) return json(req, 500, { error: 'failed' });
      return json(req, 200, { job: data ?? null });
    }
    if (doc.action === 'submit') {
      if (typeof doc.id !== 'string' || !UUID_RE.test(doc.id)) return json(req, 422, { error: 'id' });
      const failed = typeof doc.error === 'string' && doc.error !== '';
      const at = typeof doc.extracted_at_utc === 'string' && Number.isFinite(Date.parse(doc.extracted_at_utc)) ? doc.extracted_at_utc : null;
      if (!failed && (!Array.isArray(doc.rows) || at === null)) return json(req, 422, { error: 'rows' });
      const { data, error } = await db.rpc('gw_request_submit', {
        p_device: device, p_id: doc.id,
        p_result: failed ? null : doc.rows,
        p_extracted_at: failed ? null : at,
        p_error: failed ? (doc.error as string).slice(0, 500) : null,
      });
      if (error) return json(req, 500, { error: 'failed' });
      return json(req, 200, { accepted: data === true });
    }
    return json(req, 422, { error: 'action' });
  } catch {
    return json(req, 500, { error: 'failed' });
  }
});
