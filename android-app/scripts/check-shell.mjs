// Consistency check for the Android shell. It needs no Android SDK, so it runs in the normal CI and on any computer.
// It catches the mistakes that would otherwise only show up on a phone: a plugin method the web app calls but the Java no longer has,
// a resource the Java uses but nobody defined, a changed endpoint, a widened permission, a secret file committed by accident.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const shell = resolve(here, '..');
const repo = resolve(shell, '..');
const read = (p) => readFileSync(join(shell, p), 'utf8');
const problems = [];
const need = (cond, msg) => cond || problems.push(msg);

const cfg = JSON.parse(read('capacitor.config.json'));
// The committed sources are the overlay; android/ is generated from Capacitor's template + overlay by scripts/setup.sh.
const OV = 'overlay/app/src/main';
const gradle = read('overlay/app/build.gradle');
const manifest = read(`${OV}/AndroidManifest.xml`);
const main = read(`${OV}/java/com/duapharma/dua/MainActivity.java`);
const plugin = read(`${OV}/java/com/duapharma/dua/DuaDevicePlugin.java`);
const javaDir = join(shell, `${OV}/java/com/duapharma/dua`);
const javaAll = readdirSync(javaDir).filter((f) => f.endsWith('.java')).map((f) => readFileSync(join(javaDir, f), 'utf8')).join('\n');
const nativeJs = readFileSync(join(repo, 'js/core/native.js'), 'utf8');
const attendanceJs = readFileSync(join(repo, 'js/modules/manager/data/attendanceApi.js'), 'utf8');
const cname = readFileSync(join(repo, 'CNAME'), 'utf8').trim();

// 1. the live site, and nothing else, is what the app opens
const host = new URL(cfg.server?.url ?? 'http://x').host;
need(cfg.server?.url === `https://${cname}`, `server.url must be https://${cname} (the CNAME file); it is ${cfg.server?.url}`);
need(JSON.stringify(cfg.server?.allowNavigation) === JSON.stringify([host]), 'allowNavigation must list only the live site');
need(cfg.server?.cleartext === false, 'cleartext must be false');
need(/DuaAndroid\//.test(cfg.android?.appendUserAgent ?? ''), 'appendUserAgent must contain DuaAndroid/ (the web app hides Gmail by it)');
need(cfg.android?.webContentsDebuggingEnabled === false, 'web debugging must be off in the shipped app');
need(gradle.includes(`namespace = "${cfg.appId}"`) && gradle.includes(`applicationId "${cfg.appId}"`), 'appId, namespace and applicationId must match');

// 2. permissions: exactly the ones the features need
const perms = [...manifest.matchAll(/uses-permission android:name="android\.permission\.([A-Z_]+)"/g)].map((m) => m[1]).sort();
// ACCESS_BACKGROUND_LOCATION and RECEIVE_BOOT_COMPLETED are for automatic attendance (the geofence must work while Dua is closed and be
// registered again after a restart). FOREGROUND_SERVICE and FOREGROUND_SERVICE_LOCATION are for the quiet "Dua is active" anchor
// (AttendanceKeepAliveService). Nothing else may be added without changing this list on purpose.
const expected = [
  'ACCESS_BACKGROUND_LOCATION',
  'ACCESS_COARSE_LOCATION',
  'ACCESS_FINE_LOCATION',
  'FOREGROUND_SERVICE',
  'FOREGROUND_SERVICE_LOCATION',
  'INTERNET',
  'POST_NOTIFICATIONS',
  'RECEIVE_BOOT_COMPLETED',
];
need(JSON.stringify(perms) === JSON.stringify(expected), `permissions must be ${expected.join(', ')}; found ${perms.join(', ')}`);
need(/android:allowBackup="false"/.test(manifest) && /usesCleartextTraffic="false"/.test(manifest), 'backup and cleartext must be off');
need(/android:name="\.TodayWidgetProvider"[^>]*android:exported="false"/s.test(manifest), 'the widget receiver must not be exported');
need(main.includes('registerPlugin(DuaDevicePlugin.class)'), 'MainActivity must register DuaDevicePlugin');

// 2b. automatic attendance: who can reach what
need(/android:name="\.GeofenceReceiver"[^>]*android:exported="false"/s.test(manifest), 'the geofence receiver must not be exported (only Google Play services, through our PendingIntent)');
need(
  /android:name="\.BootReceiver"[\s\S]*?BOOT_COMPLETED[\s\S]*?MY_PACKAGE_REPLACED[\s\S]*?<\/receiver>/.test(manifest),
  'the boot receiver must listen for BOOT_COMPLETED and MY_PACKAGE_REPLACED (geofences are forgotten at both)',
);
need(/FLAG_MUTABLE/.test(javaAll), 'the geofence PendingIntent must be mutable on Android 12 and later (geofencing fills in the event)');
need(!/ACCESS_MEDIA_LOCATION/.test(manifest), 'do not add media-location access');
// The foreground service is only an anchor: geofences stay the engine. It must be private, of the location type, on its own silent channel,
// and must not poll location or hold a wake lock.
need(/<service[^>]*android:name="\.AttendanceKeepAliveService"[^>]*android:exported="false"[^>]*android:foregroundServiceType="location"/s.test(manifest), 'AttendanceKeepAliveService must be declared with exported="false" and foregroundServiceType="location"');
need(!/<service[^>]*android:name="\.AttendanceKeepAliveService"[^>]*android:exported="true"/s.test(manifest), 'AttendanceKeepAliveService must not be exported');
const keepAlive = readFileSync(join(javaDir, 'AttendanceKeepAliveService.java'), 'utf8');
need(/CHANNEL\s*=\s*"dua_attendance_keepalive"/.test(keepAlive) && /IMPORTANCE_MIN/.test(keepAlive), 'the keep-alive notice must use its own channel (dua_attendance_keepalive) at IMPORTANCE_MIN; an existing channel cannot be made quieter');
need(/START_STICKY/.test(keepAlive) && /ServiceCompat\.startForeground\([^;]*FOREGROUND_SERVICE_TYPE_LOCATION/.test(keepAlive), 'the keep-alive service must be START_STICKY and start with ServiceCompat and the location type');
need(!/WakeLock|requestLocationUpdates|FusedLocationProviderClient|getCurrentLocation/.test(keepAlive), 'the keep-alive service is an anchor only: no wake lock and no location polling');
need(/GEOFENCE_TRANSITION_DWELL/.test(javaAll) && /setLoiteringDelay/.test(javaAll), 'the geofence must wait for the stability period (DWELL with a loitering delay), not fire on the first touch of the edge');

// 3. every plugin method the web app calls exists in Java, and the other way round
const javaMethods = [...plugin.matchAll(/@PluginMethod\s+public void (\w+)\(/g)].map((m) => m[1]).sort();
const jsMethods = [...new Set([...(nativeJs + attendanceJs).matchAll(/\b(?:dev|native)\??\.(\w+)\(/g)].map((m) => m[1]))].filter((m) => !['catch', 'then'].includes(m)).sort();
for (const m of jsMethods) need(javaMethods.includes(m), `the web app calls DuaDevice.${m}() but DuaDevicePlugin.java has no such method`);
for (const m of javaMethods) need(jsMethods.includes(m), `DuaDevicePlugin.${m}() is never called by the web app`);

// 4. the widget talks only to our Edge Function
need(plugin.includes('AttendanceLogic.validWidgetEndpoint('), 'the plugin must check the widget endpoint with AttendanceLogic.validWidgetEndpoint (our own project, .../functions/v1/widget-today)');
need(javaAll.includes('ownFunction(endpoint, "widget-today")'), 'the widget endpoint must be pinned to our own widget-today function');
need(nativeJs.includes('/widget-today'), 'native.js must use the widget-today endpoint');

need(javaAll.includes('ownFunction(endpoint, "attendance-event")'), 'the shell must pin the automatic-attendance endpoint to our own .../functions/v1/attendance-event');
// The secrets may only go to OUR Supabase project, never to "any project on supabase.co": no wildcard host patterns, and the pinned
// hosts must be exactly the project(s) the web app itself uses (js/core/config.js).
need(!/matches\([^)]*supabase/.test(javaAll), 'no Java file may accept a wildcard supabase.co host: pin the exact project in AttendanceLogic.SUPABASE_HOSTS');
const pinned = [...(javaAll.match(/SUPABASE_HOSTS\s*=\s*\{([^}]*)\}/)?.[1] ?? '').matchAll(/"([a-z0-9]+)\.supabase\.co"/g)].map((m) => m[1]).sort();
const configRefs = [...new Set([...readFileSync(join(repo, 'js/core/config.js'), 'utf8').matchAll(/https:\/\/([a-z0-9]{15,})\.supabase\.co/g)].map((m) => m[1]))].sort();
need(pinned.length > 0, 'AttendanceLogic.SUPABASE_HOSTS must list the project host(s)');
need(JSON.stringify(pinned) === JSON.stringify(configRefs), `AttendanceLogic.SUPABASE_HOSTS (${pinned.join(', ')}) must equal the project(s) in js/core/config.js (${configRefs.join(', ')})`);
need(nativeJs.includes('/attendance-event'), 'native.js must use the attendance-event endpoint');
need(javaAll.includes('attendance-health') && !/"https:\/\/[^"]*attendance-health/.test(javaAll), 'the health report address is derived from the pinned events address, never typed in');
need(/AttendanceStore[\s\S]*"secret"/.test(javaAll) && !/Log\.[a-z]\([^;]*secret/i.test(javaAll), 'the attendance secret is kept in the encrypted store and never logged');

// 5. resources the Java uses exist
const res = join(shell, `${OV}/res`);
const resText = (dir) => readdirSync(join(res, dir)).map((f) => readFileSync(join(res, dir, f), 'utf8')).join('\n');
const defined = { string: resText('values'), layout: readdirSync(join(res, 'layout')).join('\n'), drawable: readdirSync(join(res, 'drawable')).join('\n'), xml: readdirSync(join(res, 'xml')).join('\n') };
for (const [, kind, name] of javaAll.matchAll(/\bR\.(string|layout|drawable|xml)\.(\w+)/g)) {
  const ok = kind === 'string' ? new RegExp(`<string name="${name}"`).test(defined.string) : new RegExp(`(^|\\n)${name}\\.`).test(defined[kind]);
  need(ok, `R.${kind}.${name} is used in Java but not defined`);
}
const layout = readFileSync(join(res, 'layout/widget_today.xml'), 'utf8');
for (const [, id] of javaAll.matchAll(/\bR\.id\.(\w+)/g)) need(layout.includes(`@+id/${id}`), `R.id.${id} is not in widget_today.xml`);
const generated = new Set(['file_paths']); // written by Capacitor's template, not by us
for (const [, ref] of manifest.matchAll(/@(?:xml|drawable|color)\/(\w+)/g)) {
  if (generated.has(ref)) continue;
  const found = ['xml', 'drawable'].some((d) => readdirSync(join(res, d)).some((f) => f.startsWith(`${ref}.`))) || resText('values').includes(`name="${ref}"`);
  need(found, `the manifest refers to @…/${ref} which does not exist`);
}

// 5b. barcode scanning: Google's scanner through the ML Kit plugin. It needs no camera permission (the scanner screen is Google's), so the
// permission list above must stay as it is; what it does need is the plugin, pinned, and Google's module requested at install time.
const shellPkg = JSON.parse(read('package.json'));
const scanVersion = shellPkg.dependencies?.['@capacitor-mlkit/barcode-scanning'];
need(/^\d+\.\d+\.\d+$/.test(scanVersion ?? ''), '@capacitor-mlkit/barcode-scanning must be a dependency pinned to an exact version');
need(
  /com\.google\.mlkit\.vision\.DEPENDENCIES"\s+android:value="barcode_ui"/.test(manifest),
  'the manifest must ask Google Play services for the barcode_ui module (meta-data com.google.mlkit.vision.DEPENDENCIES)',
);
need(!perms.includes('CAMERA'), "Google's scanner needs no CAMERA permission; do not add it unless the web camera is moved into the app on purpose");
const googleScanJs = readFileSync(join(repo, 'js/core/googleScan.js'), 'utf8');
const scanDefs = join(shell, 'node_modules/@capacitor-mlkit/barcode-scanning/dist/esm/definitions.d.ts');
let scanDefsText = null;
try {
  scanDefsText = readFileSync(scanDefs, 'utf8');
} catch {
  // node_modules not installed (npm ci has not run): the method check below is skipped, the rest still ran
}
if (scanDefsText) {
  for (const m of ['scan', 'isGoogleBarcodeScannerModuleAvailable', 'installGoogleBarcodeScannerModule']) {
    need(new RegExp(`\\.${m}\\(`).test(googleScanJs), `core/googleScan.js no longer calls BarcodeScanner.${m}()`);
    need(new RegExp(`\\b${m}\\(`).test(scanDefsText), `core/googleScan.js calls BarcodeScanner.${m}() but the plugin does not have it`);
  }
  for (const f of googleScanJs.match(/GOOGLE_SCAN_FORMATS = \[([^\]]*)\]/)?.[1].match(/'([A-Z0-9_]+)'/g) ?? []) {
    need(scanDefsText.includes(`= ${f.replace(/'/g, '"')}`), `core/googleScan.js asks for the barcode format ${f}, which the plugin does not define`);
  }
}

// 6. nothing secret is committed (a developer may keep google-services.json locally; it is git-ignored, so only tracked files count)
let tracked = [];
try {
  tracked = execFileSync('git', ['ls-files', '--', shell], { cwd: repo, encoding: 'utf8' }).split('\n').filter(Boolean);
} catch {
  // not a git checkout (a source archive): fall back to scanning the overlay and scripts only
  const walk = (d, out = []) => {
    for (const n of readdirSync(d)) {
      if (['node_modules', 'android'].includes(n)) continue;
      const f = join(d, n);
      statSync(f).isDirectory() ? walk(f, out) : out.push(f);
    }
    return out;
  };
  tracked = walk(shell);
}
for (const f of tracked) need(!/google-services\.json$|\.jks$|\.keystore$|keystore\.properties$/.test(f), `a secret file is tracked: ${f}`);
need(!tracked.some((f) => /android-app\/android\//.test(f)), 'the generated android/ project must not be committed (scripts/setup.sh rebuilds it)');

if (problems.length) {
  console.error(`Android shell check FAILED:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`Android shell check passed (${javaMethods.length} plugin methods, ${perms.length} permissions).`);
