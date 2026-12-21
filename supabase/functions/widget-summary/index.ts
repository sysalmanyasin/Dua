// Dua for Windows desktop widget: closing summary, lifetime sales and this month's target. Public by design (the widget has no web
// login), so it answers only these two questions and logs nothing that contains a code or a token:
//   { action: "pair", code }                 -> { device_id, token, label }   (a one-time code from the owner; the token is shown ONCE)
//   { action: "summary", device_id, token }  -> { as_of, closing, lifetime, month }   (read-only)
// The database decides with the person's CURRENT permissions on every read. A wrong, used or expired code, a wrong token, a revoked PC,
// a switched-off person and a removed right all look the same: 401. The service-role key stays here on the server; the PC only ever
// holds its own revocable token. See migration 1701_win_widget and docs/WINDOWS_APP.md.
import { serviceClient } from '../_shared/clients.ts';
import { json, preflight, readJson } from '../_shared/http.ts';
import { parseWinWidgetRequest, sha256Hex } from '../_shared/widget.ts';

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== 'POST') return json(req, 405, { error: 'POST only' });
  const parsed = parseWinWidgetRequest(await readJson(req));
  if (!parsed) return json(req, 400, { error: 'bad request' });
  try {
    if (parsed.action === 'pair') {
      const { data, error } = await serviceClient().rpc('win_widget_redeem', { p_code_hash: await sha256Hex(parsed.code) });
      if (error) return json(req, 500, { error: 'failed' });
      if (!data) return json(req, 401, { error: 'code not valid' });
      return json(req, 200, data);
    }
    const { data, error } = await serviceClient().rpc('win_widget_summary', {
      p_device_id: parsed.deviceId,
      p_token_hash: await sha256Hex(parsed.token),
    });
    if (error) return json(req, 500, { error: 'failed' });
    if (!data) return json(req, 401, { error: 'pair again' });
    return json(req, 200, data);
  } catch {
    return json(req, 500, { error: 'failed' });
  }
});
