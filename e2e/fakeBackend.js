// A stand-in for Supabase: every request to it is answered here, so the tests can never read or write live data.
import { readFileSync, readdirSync } from 'node:fs';

const HOST = 'https://sdsynzsflubdxnelgthh.supabase.co';
const migrations = new URL('../supabase/migrations/', import.meta.url);

// Empty answers in the shape the database really returns, for the screens that need one. Anything else answers null.
const EMPTY_RPC = {
  closing_credit_ledger: [],
  closing_misc_ledger: { as_of: null, open: [], closed: [] },
  closing_book: [],
  ebill_staff_list: [],
  audit_my_assignments: [],
  audit_expiry_overview: { racks: [], assignments: [], records: [], my_racks: [], staff: [] },
  workspace_list_documents: [],
};

// Every permission-shaped literal in the migrations; extra strings are harmless.
export const ALL_PERMISSIONS = [
  ...new Set(
    readdirSync(migrations).flatMap((f) =>
      [...readFileSync(new URL(f, migrations), 'utf8').matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map((m) => m[1]),
    ),
  ),
];

export async function fakeBackend(page, { permissions = ALL_PERMISSIONS, signedIn = true } = {}) {
  const context = {
    user_id: '00000000-0000-4000-8000-000000000001',
    username: 'e2e',
    full_name: 'Test Owner',
    role: 'admin',
    mfa_ok: true,
    permissions,
    modules_disabled: [],
  };

  await page.routeWebSocket(/supabase\.co/, () => {}); // live updates: accepted, never sends
  await page.route(`${HOST}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    let body = [];
    if (pathname.endsWith('/rpc/my_context')) body = context;
    else if (pathname.includes('/rpc/')) body = EMPTY_RPC[pathname.split('/rpc/')[1]] ?? null;
    else if (pathname.includes('/functions/')) body = {};
    return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify(body) });
  });

  if (signedIn)
    await page.addInitScript((userId) => {
      const session = {
        access_token: 'fake-token',
        refresh_token: 'fake-refresh',
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: userId, aud: 'authenticated' },
      };
      localStorage.setItem('sb-sdsynzsflubdxnelgthh-auth-token', JSON.stringify(session));
    }, context.user_id);
}
