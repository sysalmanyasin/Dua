// Starts the "Restore test" GitHub workflow from the Tools tab. Caller must be the owner with the second factor (tools.view is exactly the
// check that lets the Tools tab load). It only asks GitHub to start a run of a fixed workflow on main; the passphrase, the Drive access and the
// scratch database string stay inside GitHub and never pass through this function or the browser.
// POST {} -> { ok: true }
// Environment: GITHUB_DISPATCH_TOKEN (a fine-grained token for this one repository with only "Actions: read and write"),
//              optional GITHUB_REPO (default sysalmanyasin/Dua). The token is never returned or logged.
import { serviceClient, userClient } from '../_shared/clients.ts';
import { json, preflight } from '../_shared/http.ts';

const WORKFLOW = 'restore-drill.yml';
const REF = 'main';
const COOLDOWN_MINUTES = 15;
const ACTION = 'ops.restore_drill_requested';

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== 'POST') return json(req, 405, { error: 'method' });

  const authHeader = req.headers.get('authorization') ?? '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) return json(req, 401, { error: 'auth' });
  const caller = userClient(authHeader);
  const { data: who } = await caller.auth.getUser();
  const { data: allowed } = await caller.rpc('has_perm', { p_key: 'tools.view' });
  if (!who?.user || allowed !== true) return json(req, 403, { error: 'forbidden' });

  const token = Deno.env.get('GITHUB_DISPATCH_TOKEN') ?? '';
  if (!token) {
    return json(req, 500, { error: 'not_set_up', message: 'The restore test button is not set up yet: the GitHub token is missing on the server. See docs/RUNBOOK.md.' });
  }
  const repo = Deno.env.get('GITHUB_REPO') ?? 'sysalmanyasin/Dua';
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return json(req, 500, { error: 'not_set_up', message: 'GITHUB_REPO is not valid.' });

  // One run at a time is enough: a second tap within the cooldown is refused (the first is probably still running).
  const db = serviceClient();
  const since = new Date(Date.now() - COOLDOWN_MINUTES * 60_000).toISOString();
  const { count } = await db.from('activity_log').select('id', { count: 'exact', head: true }).eq('action', ACTION).gte('at', since); // activity_log's time column is `at`
  if ((count ?? 0) > 0) {
    return json(req, 429, { error: 'recent', message: `A restore test was started in the last ${COOLDOWN_MINUTES} minutes. Wait for its result.` });
  }

  let res: Response;
  try {
    res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${WORKFLOW}/dispatches`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'dua-restore-drill',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ref: REF }),
    });
  } catch {
    return json(req, 502, { error: 'github_unreachable', message: 'Could not reach GitHub. Try again in a minute.' });
  }
  // GitHub answers 204 with no body when the run has been queued.
  if (res.status !== 204) {
    await res.body?.cancel().catch(() => undefined);
    if (res.status === 401 || res.status === 403) {
      return json(req, 502, { error: 'github_refused', message: 'GitHub refused the saved token. It may have expired: make a new one and save it again (docs/RUNBOOK.md).' });
    }
    if (res.status === 404 || res.status === 422) {
      return json(req, 502, { error: 'github_no_workflow', message: 'GitHub could not find the restore test workflow on main. It may not be merged yet.' });
    }
    return json(req, 502, { error: 'github_error', message: `GitHub did not start the restore test (status ${res.status}).` });
  }

  await db.from('activity_log').insert({ user_id: who.user.id, action: ACTION, entity: 'restore_drill', entity_id: WORKFLOW, new_value: { ref: REF } });
  return json(req, 200, { ok: true });
});
