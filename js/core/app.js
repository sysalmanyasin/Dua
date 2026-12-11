import { consumeRecoveryLink, loadContext } from './auth.js';
import { startNative } from './native.js';
import { loadOfflineContext } from './offlineContext.js';
import { getConfig } from './config.js';
import { installGlobalHandlers, log } from './logger.js';
import { loadManifests, setBrokenHandler } from './registry.js';
import { showBlocked, showLogin, showMfa, showNewPassword } from './screens.js';
import { startShell } from './shell.js';
import { html, render } from '../shared/html.js';
import { installSignOutGuard, registerManifestOutboxes } from '../shared/outbox.js';
import { installNativeFiles } from '../shared/nativeFiles.js';

const root = document.getElementById('app');
let stopRouter = null;

async function route() {
  stopRouter?.();
  stopRouter = null;
  const { db } = await import('./supabase.js');
  const { data } = await db().auth.getSession();
  // The saved login token has expired and there is no connection to renew it: open Emergency Billing from the small saved context.
  const away = !data.session && navigator.onLine === false ? loadOfflineContext() : null;
  if (!data.session && !away) return showLogin(root, { onDone: route });

  const ctx = away ?? (await loadContext());
  if (!ctx) return showBlocked(root, 'This account is not active. Ask the owner to enable it.');
  if (!ctx.mfa_ok) {
    return showMfa(root, { onDone: route });
  }
  const manifests = await loadManifests();
  await registerManifestOutboxes(manifests); // unsent work on this device blocks signing out (OD-6)
  installSignOutGuard();
  // The shared menu layout is read after the menu first draws from the copy on this device. Not read when working offline from the saved context.
  const loadLayout = away
    ? undefined
    : async () => (await import('../shared/navLayoutStore.js')).loadLayout((await import('./supabase.js')).db());
  stopRouter = startShell(root, ctx, manifests, { loadLayout });
  if (!away) startNative(ctx); // Android app only: push registration and the Today's Sale widget (never throws, not awaited)
}

async function boot() {
  installGlobalHandlers();
  installNativeFiles(); // Android app only: saving, opening and outside links (does nothing in a browser)
  setBrokenHandler((id, reason) => log.error('module manifest failed', { module: id, message: String(reason) }));
  if (!getConfig().configured) {
    return render(
      root,
      html`<main class="auth">
        <section class="card auth-card">
          <h1>Not configured</h1>
          <p class="muted">Set the Supabase URL and publishable key for this environment in js/core/config.js.</p>
        </section>
      </main>`,
    );
  }
  const { db } = await import('./supabase.js');
  db().auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') route();
  });
  // A reset-password email lands here with the session in the address; the new-password screen replaces the normal start.
  const link = await consumeRecoveryLink();
  if (link.kind === 'recovery') showNewPassword(root, { onDone: route });
  else if (link.kind === 'error')
    showLogin(root, { onDone: route, tab: 'admin', message: 'That reset link has expired or was already used. Request a new one.' });
  else await route();
  // After the first screen is up: keep a saved copy of the app so the next visit opens fast (and Emergency Billing opens offline). Never blocks or breaks start-up.
  import('./swRegister.js').then((m) => m.registerWorkerWhenIdle()).catch(() => {});
}

boot().catch((e) => {
  log.error('boot failed', { message: String(e?.message ?? e) });
  render(
    root,
    html`<main class="auth">
      <section class="card auth-card">
        <h1>Something went wrong</h1>
        <p class="muted">Reload the page. If it keeps happening, tell the owner.</p>
      </section>
    </main>`,
  );
});
