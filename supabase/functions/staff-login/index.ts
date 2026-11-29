// POST {username, pin} -> {access_token, refresh_token, expires_in}
// Lockout: 5 wrong PINs lock the username for 1 hour (30 per IP per hour). The owner can unlock early. Generic errors only.
// PINs are exactly 4 digits. The attempt is reserved in the database BEFORE Supabase Auth is called (login_attempt_reserve, migration
// 1409), so parallel requests cannot outrun the limit: each one is counted under a lock before it is allowed to try.
import { anonClient, serviceClient } from '../_shared/clients.ts';
import { authPasswordFor } from '../_shared/codes.ts';
import { json, pinPepper, preflight, readJson, requestIpHash, sleep, staffDomain } from '../_shared/http.ts';
import { LOCK_WINDOW_MIN, MAX_FAILS_PER_IP, MAX_FAILS_PER_USER, normalizeUsername, staffEmail, validLoginPin, validUsername } from '../_shared/validate.ts';

const BAD = { error: 'invalid', message: 'Invalid username or PIN.' };

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== 'POST') return json(req, 405, { error: 'method' });

  const body = await readJson(req);
  const username = normalizeUsername(body?.username);
  const pin = body?.pin;
  if (!validUsername(username) || !validLoginPin(pin)) return json(req, 400, BAD);

  // Derived before any attempt is counted: a server set-up problem (PIN_PEPPER) must never use up a person's attempts.
  let password: string;
  try {
    password = await authPasswordFor(pinPepper(), username, pin);
  } catch {
    return json(req, 500, { error: 'server', message: 'Sign-in is not set up correctly. Tell the owner.' }); // PIN_PEPPER missing
  }

  const db = serviceClient();
  const iph = await requestIpHash(req);
  const { data: reservation, error: reserveError } = await db.rpc('login_attempt_reserve', {
    p_username: username,
    p_ip_hash: iph,
    p_max_user: MAX_FAILS_PER_USER,
    p_max_ip: MAX_FAILS_PER_IP,
    p_window_min: LOCK_WINDOW_MIN,
  });
  if (reserveError) {
    // Fail closed: if attempts cannot be counted, nobody gets to try a PIN.
    return json(req, 503, { error: 'server', message: 'Sign-in is temporarily unavailable. Try again in a minute.' });
  }
  if (reservation === null || reservation === undefined) {
    return json(req, 429, { error: 'locked', message: 'Too many attempts. Try again in about an hour or ask the owner to unlock you.' });
  }

  const { data: profile } = await db.from('profiles').select('user_id, role_template, disabled_at, expires_at').eq('username', username).maybeSingle();
  const usable = profile && profile.role_template !== 'admin' && !profile.disabled_at &&
    (!profile.expires_at || new Date(profile.expires_at) > new Date());

  let session: { access_token: string; refresh_token: string; expires_in: number } | null = null;
  if (usable) {
    const { data, error } = await anonClient().auth.signInWithPassword({ email: staffEmail(username, staffDomain()), password });
    if (!error && data.session) {
      session = { access_token: data.session.access_token, refresh_token: data.session.refresh_token, expires_in: data.session.expires_in };
    }
  } else {
    await sleep(300); // keep timing similar for unknown/disabled accounts
  }

  // A wrong PIN needs nothing more: the reserved attempt already counts as a failure.
  if (!session) return json(req, 401, BAD);
  const { error: succeedError } = await db.rpc('login_attempt_succeed', { p_id: reservation, p_username: username });
  if (succeedError) console.error('staff-login: could not clear the failed-attempt count'); // the person is still let in
  return json(req, 200, session);
});
