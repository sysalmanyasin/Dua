// Consistency check for the Windows shell. It needs no Rust, no Windows and no network, so it runs in the normal CI and anywhere.
// It catches the mistakes that would otherwise only show up on a user's PC: a changed site address, a widened permission,
// versions that disagree, a private key committed by accident, an updater feed that points at the wrong place.
//   node scripts/check-shell.mjs            normal check (a placeholder public key is allowed while the project is being set up)
//   node scripts/check-shell.mjs --release  also demands a real public key (the release workflow runs this)
//   node scripts/check-shell.mjs --tag win-v1.0.1   also demands the tag equals the app version
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const shell = resolve(here, '..');
const repo = resolve(shell, '..');
const read = (p) => readFileSync(join(shell, p), 'utf8');
const problems = [];
const need = (cond, msg) => cond || problems.push(msg);

const args = process.argv.slice(2);
const release = args.includes('--release');
const tagIdx = args.indexOf('--tag');
const tag = tagIdx >= 0 ? args[tagIdx + 1] : null;

const conf = JSON.parse(read('src-tauri/tauri.conf.json'));
const pkg = JSON.parse(read('package.json'));
const cargo = read('src-tauri/Cargo.toml');
const config = read('src-tauri/src/config.rs');
const lib = read('src-tauri/src/lib.rs');
const cname = readFileSync(join(repo, 'CNAME'), 'utf8').trim();

// 1. the live site, and nothing else, is what the app opens
const rs = (name) => new RegExp(`pub const ${name}: &str = "([^"]*)";`).exec(config)?.[1];
need(rs('SITE_URL') === `https://${cname}/`, `SITE_URL must be https://${cname}/ (the CNAME file); it is ${rs('SITE_URL')}`);
need(rs('SITE_HOST') === cname, `SITE_HOST must be ${cname} (the CNAME file); it is ${rs('SITE_HOST')}`);
need(Array.isArray(conf.app?.windows) && conf.app.windows.length === 0, 'tauri.conf.json must declare no windows: the main window is created in Rust with the navigation lock');
need(!conf.app?.withGlobalTauri, 'withGlobalTauri must stay off: the website must not see native functions');
need(!/dangerous/i.test(JSON.stringify(conf)), 'no "dangerous*" setting may appear in tauri.conf.json');

// 2. permissions. The website gets exactly two native commands (receipt printing, capabilities/receipt.json), scoped to the Dua address
//    and the main window. Only the local widget window may call the three widget commands, and be dragged. Nothing else gets anything.
const capDir = join(shell, 'src-tauri/capabilities');
const WIDGET_PERMISSIONS = ['core:window:allow-start-dragging', 'allow-widget-refresh', 'allow-widget-pair', 'allow-widget-unpair'];
const RECEIPT_PERMISSIONS = ['allow-receipt-printer-ready', 'allow-print-receipt'];
const sameSet = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const siteHost = /SITE_HOST: &str = "([^"]+)"/.exec(read('src-tauri/src/config.rs'))?.[1];
for (const f of readdirSync(capDir).filter((n) => n.endsWith('.json'))) {
  const cap = JSON.parse(readFileSync(join(capDir, f), 'utf8'));
  need(!cap.windows?.includes('*'), `capabilities/${f}: windows must be listed by label, never "*"`);
  if (f === 'receipt.json') {
    need(JSON.stringify(cap.windows) === '["main"]', 'capabilities/receipt.json must be for the window "main" only');
    need(
      JSON.stringify(cap.remote) === JSON.stringify({ urls: [`https://${siteHost}/*`] }),
      `capabilities/receipt.json: remote must be exactly the Dua address https://${siteHost}/*`,
    );
    need(sameSet(cap.permissions ?? [], RECEIPT_PERMISSIONS), `capabilities/receipt.json permissions must be exactly: ${RECEIPT_PERMISSIONS.join(', ')}`);
    continue;
  }
  need(!cap.remote, `capabilities/${f}: "remote" would give the website native commands`);
  if (f === 'default.json') {
    need(JSON.stringify(cap.windows) === '["main"]', 'capabilities/default.json must be for the window "main" only');
    need((cap.permissions ?? []).length === 0, 'capabilities/default.json must stay empty (the main window shows the website)');
  } else if (f === 'widget.json') {
    need(JSON.stringify(cap.windows) === '["widget"]', 'capabilities/widget.json must be for the window "widget" only');
    need(sameSet(cap.permissions ?? [], WIDGET_PERMISSIONS), `capabilities/widget.json permissions must be exactly: ${WIDGET_PERMISSIONS.join(', ')}`);
  } else need(false, `capabilities/${f}: unknown capability file; add it to check-shell.mjs on purpose, with its reason`);
}
// the commands declared in build.rs are exactly the ones the two permission files name, and each one refuses any other window
const declared = /commands\(&\[([^\]]*)\]\)/.exec(read('src-tauri/build.rs'))?.[1].match(/"([a-z_]+)"/g)?.map((c) => c.replaceAll('"', '')) ?? [];
need(
  sameSet(
    declared.map((c) => 'allow-' + c.replaceAll('_', '-')),
    [...WIDGET_PERMISSIONS.filter((p) => p.startsWith('allow-')), ...RECEIPT_PERMISSIONS],
  ),
  `build.rs commands (${declared.join(', ')}) do not match the permissions in widget.json and receipt.json`,
);
need((read('src-tauri/src/widget/mod.rs').match(/only_widget\(&window\)\?;/g) ?? []).length === 3, 'every widget command must start with only_widget(&window)?');
need((read('src-tauri/src/receipt/mod.rs').match(/only_main\(&window\)\?;/g) ?? []).length === 2, 'every receipt command must start with only_main(&window)?');
need(/generate_handler!\[([^\]]*)\]/.exec(read('src-tauri/src/lib.rs'))?.[1].split(',').filter((c) => c.trim()).length === declared.length, 'lib.rs registers a different number of commands than build.rs declares');
// receipt printing never lets the website name a printer: no printer argument on the commands
need(!/fn print_receipt\([^)]*printer/.test(read('src-tauri/src/receipt/mod.rs')), 'print_receipt must not take a printer name from the website');
// the widget talks to our own Edge Function only, and its page loads nothing from the internet
const projectUrl = /url:\s*'(https:\/\/[a-z0-9]+\.supabase\.co)'/.exec(readFileSync(join(repo, 'js/core/config.js'), 'utf8'))?.[1];
need(rs('WIDGET_ENDPOINT') === `${projectUrl}/functions/v1/widget-summary`, `WIDGET_ENDPOINT must be ${projectUrl}/functions/v1/widget-summary; it is ${rs('WIDGET_ENDPOINT')}`);
for (const f of ['widget.html', 'widget.css', 'widget.js']) need(!/https?:\/\//i.test(read(`www/${f}`)), `www/${f} must not load or name anything on the internet`);
need(!/token/i.test(read('www/widget.js').replace(/\/\/.*$/gm, '')), 'www/widget.js must never handle the token (it stays in Rust)');

// 3. updater: signed, from our own release feed, over https
const up = conf.plugins?.updater ?? {};
const wantEndpoint = 'https://github.com/sysalmanyasin/Dua/releases/download/windows-latest/latest.json';
need(JSON.stringify(up.endpoints) === JSON.stringify([wantEndpoint]), `updater endpoints must be exactly [${wantEndpoint}]`);
need(conf.bundle?.createUpdaterArtifacts === true, 'bundle.createUpdaterArtifacts must be true (the signed installer and its .sig)');
const PLACEHOLDER = 'REPLACE_WITH_UPDATER_PUBLIC_KEY';
if (up.pubkey === PLACEHOLDER) need(!release, 'the updater public key is still the placeholder: run `tauri signer generate` and paste the public key (docs/WINDOWS_APP.md, step 1)');
else need(typeof up.pubkey === 'string' && up.pubkey.length > 40, 'updater.pubkey must be the public key from `tauri signer generate`');

// 4. one version everywhere, and the tag says the same
const cargoVersion = /^version = "([^"]+)"/m.exec(cargo)?.[1];
need(conf.version === pkg.version && conf.version === cargoVersion, `versions disagree: tauri.conf.json ${conf.version}, package.json ${pkg.version}, Cargo.toml ${cargoVersion}`);
need(/^\d+\.\d+\.\d+$/.test(conf.version ?? ''), `version must look like 1.2.3 (got ${conf.version})`);
const lockVersion = /name = "dua-windows"\r?\nversion = "([^"]+)"/.exec(read('src-tauri/Cargo.lock'))?.[1];
need(lockVersion === conf.version, `Cargo.lock says ${lockVersion} but the app is ${conf.version}: run node scripts/bump-version.mjs ${conf.version}`);
const npmLock = JSON.parse(read('package-lock.json'));
need(npmLock.version === conf.version && npmLock.packages?.['']?.version === conf.version, 'package-lock.json version disagrees: run node scripts/bump-version.mjs ' + conf.version);
if (tag) need(tag === `win-v${conf.version}`, `tag ${tag} does not match the app version: expected win-v${conf.version}`);

// 5. structure the features rely on
need(/single_instance/.test(lib) && lib.indexOf('single_instance') < lib.indexOf('tauri_plugin_opener'), 'the single-instance plugin must be registered first');
need(/on_navigation/.test(read('src-tauri/src/windows/main_window.rs')), 'the main window must keep its navigation lock');
need(conf.bundle?.windows?.nsis?.installMode === 'currentUser', 'NSIS installMode must be currentUser (no administrator prompt, so updates install quietly)');

// 6. nothing secret in this folder
const SKIP = new Set(['node_modules', 'target', 'gen']);
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else {
      need(!/\.(key|pfx|p12|exe|msi|sig)$/i.test(name), `${full.slice(shell.length + 1)}: key, certificate or installer files must not be committed`);
      if (/\.(json|toml|rs|mjs|md|html)$/.test(name) && /untrusted comment: (?:rsign )?encrypted secret key/i.test(readFileSync(full, 'utf8')))
        problems.push(`${full.slice(shell.length + 1)}: looks like an updater PRIVATE key`);
    }
  }
})(shell);

if (problems.length) {
  console.error('Windows shell check FAILED:\n' + problems.map((p) => ' - ' + p).join('\n'));
  process.exit(1);
}
console.log(`Windows shell check passed (version ${conf.version}${up.pubkey === PLACEHOLDER ? ', public key still a placeholder' : ''}).`);
