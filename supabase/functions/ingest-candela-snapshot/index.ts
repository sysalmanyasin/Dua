// Candela Gateway, phase 1: the gateway client on SERVER16 posts its snapshot here (gzip or plain JSON) instead of writing /inventory.json to Dropbox.
// Design: docs/modules/gateway-design.md. The snapshot has the same five keys as the Dropbox file plus source, schema_version, extracted_at_utc, completed, row_counts.
//
// Who may call: a device holding a token. The client sends it in the x-gateway-token header (64 hex characters). Only the SHA-256 of the token is
// stored (gw_devices); the function hashes what it receives and asks the database whose it is (gw_auth_device). An unknown, disabled or revoked
// token all answer 401. No service-role key and no Dropbox secret ever reaches the gateway PC.
//
// What it does is decided HERE, not by the client, with the function secret GATEWAY_INGEST_MODE:
//   shadow (default when unset)  compares the snapshot with the live tables and saves only the comparison (gw_shadow_report). The Dropbox sync stays
//                                the only writer of the live inventory tables.
//   live                         applies the snapshot like the Dropbox sync does (inventory_apply_sync_body, migration 0307, source 'gateway'):
//                                one atomic call, the 20% removal guard, the advisory lock (409), failures written to inventory_sync_log.
//                                Switch to live only after the shadow comparison is accepted AND the cron job inventory-hourly-sync is disabled.
//   off (or any other value)     answers 503 and does nothing.
//
// Secrets (Dashboard -> Edge Functions -> Secrets; never in Git): GATEWAY_INGEST_MODE (optional). SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected.
import { serviceClient } from '../_shared/clients.ts';
import { json, preflight } from '../_shared/http.ts';
import { sha256Hex } from '../_shared/widget.ts';
import { buildPayload, type InventoryFile } from '../_shared/inventory-payload.ts';
import { checkSnapshotEnvelope, ingestMode, readSnapshotBody, TOKEN_RE } from '../_shared/gateway.ts';

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== 'POST') return json(req, 405, { error: 'method' });

  // ── who is calling? (before the body is read) ──
  const token = req.headers.get('x-gateway-token') ?? '';
  if (!TOKEN_RE.test(token)) return json(req, 401, { error: 'auth' });
  const db = serviceClient();
  let deviceId: string;
  try {
    const { data, error } = await db.rpc('gw_auth_device', { p_token_hash: await sha256Hex(token) });
    if (error) return json(req, 500, { error: 'failed' });
    if (typeof data !== 'string' || data === '') return json(req, 401, { error: 'auth' });
    deviceId = data;
  } catch {
    return json(req, 500, { error: 'failed' });
  }

  const mode = ingestMode(Deno.env.get('GATEWAY_INGEST_MODE'));
  if (mode === 'off') return json(req, 503, { error: 'ingest is switched off' });

  const startedAt = Date.now();
  // The run status must never hide the real answer, so a failure to record it is swallowed.
  const record = async (ok: boolean, error: string | null, rowCounts: Record<string, number> | null, extractedAt: string | null) => {
    try {
      await db.rpc('gw_record_run', {
        p_device: deviceId, p_mode: mode, p_ok: ok, p_error: error, p_duration_ms: Date.now() - startedAt,
        p_row_counts: rowCounts, p_schema: 1, p_extracted_at: extractedAt,
      });
    } catch (_e) { /* ignored on purpose */ }
  };
  // In live mode a refused or failed snapshot is also written to the sync log the owner already watches. Shadow mode never touches it.
  const fail = async (status: number, error: string, detail?: string) => {
    await record(false, detail ? `${error}: ${detail}` : error, null, null);
    if (mode === 'live') {
      try {
        await db.rpc('inventory_log_sync_failure', { p_error: detail ? `${error}: ${detail}` : error, p_source: 'gateway', p_triggered_by: null });
      } catch (_e) { /* ignored on purpose */ }
    }
    return json(req, status, { error });
  };

  try {
    const body = await readSnapshotBody(req);
    if (!body.ok) return await fail(body.status, body.error);
    const env = checkSnapshotEnvelope(body.doc, Date.now(), mode === 'live');
    if (!env.ok) return await fail(422, env.error);

    const payload = buildPayload(body.doc as InventoryFile);
    if (payload.products.length === 0) return await fail(422, "Snapshot's products array is empty or has no named products");

    if (mode === 'shadow') {
      const { data, error } = await db.rpc('gw_shadow_report_body', {
        meta: { device_id: deviceId, extracted_at_utc: env.envelope.extractedAt, mode: 'shadow' },
        ...payload,
      });
      if (error) return await fail(500, 'Shadow comparison failed; nothing was changed', error.message);
      const out = (data ?? {}) as Record<string, unknown>;
      await record(true, null, env.envelope.rowCounts, env.envelope.extractedAt);
      return json(req, 200, { ok: true, mode: 'shadow', reportId: out.report_id ?? null, headline: out.headline ?? null, receivedAt: new Date().toISOString() });
    }

    // live: the same single unnamed jsonb parameter the Dropbox sync uses (migration 0307). The gateway can never confirm a large removal.
    const applyBody = {
      meta: { source: 'gateway', triggered_by: null, force: false, content_hash: null },
      ...payload,
    };
    let res = await db.rpc('inventory_apply_sync_body', applyBody);
    // The apply is atomic and repeatable: after a statement timeout one retry after a short wait is safe; only a second failure is logged.
    if (res.error && /statement timeout|canceling statement/i.test(res.error.message)) {
      await new Promise((resolve) => setTimeout(resolve, 5000));
      res = await db.rpc('inventory_apply_sync_body', applyBody);
    }
    const { data, error } = res;
    if (error) return await fail(500, 'Sync failed; previous data kept', error.message);

    const out = (data ?? {}) as Record<string, unknown>;
    if (out.busy === true) {
      await record(false, 'another sync was running', null, null);
      return json(req, 409, { error: 'Another sync is already running. Nothing was changed.' });
    }
    // Refusals are already written to the sync log by the database.
    if (out.refused === true) {
      await record(false, `refused: would remove ${out.wouldRemove} of ${out.active} active products`, null, null);
      return json(req, 422, {
        error: `Refused: this sync would remove ${out.wouldRemove} of ${out.active} active products. Nothing was changed.`,
        refused: true, wouldRemove: out.wouldRemove, active: out.active,
      });
    }
    await record(true, null, env.envelope.rowCounts, env.envelope.extractedAt);
    return json(req, 200, { ...out, mode: 'live', syncedAt: new Date().toISOString() });
  } catch (e) {
    return await fail(500, 'Ingest failed; previous data kept', String(e));
  }
});
