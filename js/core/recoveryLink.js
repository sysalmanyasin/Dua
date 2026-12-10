// Reads the link in a Supabase password-reset email: https://site/#access_token=…&refresh_token=…&type=recovery
// (The client is created with detectSessionInUrl: false, so the app reads this itself.)
export function parseRecoveryHash(hash) {
  const p = new URLSearchParams(String(hash ?? '').replace(/^#/, ''));
  if (p.get('error') && p.get('error_code')) return { kind: 'error', code: p.get('error_code') };
  if (p.get('type') === 'recovery' && p.get('access_token') && p.get('refresh_token'))
    return { kind: 'recovery', accessToken: p.get('access_token'), refreshToken: p.get('refresh_token') };
  return { kind: 'none' };
}
