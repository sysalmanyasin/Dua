# Android app: architecture, setup and limits

> Written 25 Nov 2026 with the first version of `android-app/`. **Update, Audit 0 (27 Nov 2026):** the sentence below that the native code was "never compiled" is out of date: `.github/workflows/android-build.yml` exists and the GitHub Actions API shows an "Android APK" run on commit `07e87e4` with conclusion `success` (logs not read by the audit). The Gradle unit test (`AttendanceLogicTest`) and APK build were **not** run in the audit sandbox; `node android-app/scripts/check-shell.mjs` passes. Migrations `1401`, `1402`, `1403` and `0110`-`0112` are on `main`; the project's own notes say `1403` was applied live on 27 Nov, which the audit did not re-check. No real-device test is recorded in this audit. Read section 0 as the state at writing, not today.

## 0. What is proven and what is not

| Part | Status (11 Dec 2026; the table that stood here was written on 21 Nov before anything was applied) |
|---|---|
| Database: attendance (`0110`) and Android/push/widget (`1401`) and later `14xx` | **Applied to the live project**: `1401` to `1411` and `0110` are in the live migration registry (read 10 Dec 2026), the same versions as the repository. Tested in CI (database job green on `757e3c2`). |
| Edge Functions `notify-push`, `widget-today`, `attendance-*` | **Deployed** (live function list, 10 Dec 2026); the `notify-drain` cron job posts to `/notify-push`. Live data shows real use: 215 notifications with status `sent` (last sent 10 Dec 2026 19:53 UTC) and 5 `failed`; 8 registered devices, 5 with a working push address; 78 attendance rows (52 `auto`, 26 `app`, latest 10 Dec 18:07 UTC) and 1 push rule. Function bodies were not compared with the repository (KI-10). |
| Web: Attendance page, `js/core/native.js`, Gmail hidden in the app | Unit and jsdom tests pass (CI and local, 11 Dec 2026). The live attendance rows show the app is in use; a formal real-device acceptance record was not found. |
| Android project (`android-app/`) | **Compiled in GitHub Actions** (`android-build.yml`, last run on `main` 29 Nov 2026 at `d86da26`, success). `main` has Android changes since (`a15605c`, and PR #217 on 12 Dec 2026, which adds a native files plugin `DuaFilesPlugin.java` and `js/shared/nativeFiles.js` for opening and saving files) that no Actions run has built. `scripts/check-shell.mjs` passes (11 plugin methods, 8 permissions). Release signing and the Play/side-load path are owner steps. |

## 1. The idea

**Do not build an Android copy of Dua. Build an Android extension of Dua.**

```
dua.duapharma.com (the web app, deployed from main by GitHub Pages)   ← all modules, all screens, all business rules
        ▲  the APK just opens this address (capacitor.config.json: server.url)
Dua APK (Capacitor)  ─ push (Firebase) ─ location + mock flag ─ Today's Sale widget
        ▼
Supabase: Auth · RLS · database functions · Edge Functions notify-push, widget-today
```

The APK contains no Dua screens. A web change reaches every phone the moment it is deployed. The APK changes only when the **native** part changes.

## 2. What needs a new APK, and what does not

| Change | New APK? |
|---|---|
| Any web screen, module, report, rule | No |
| Attendance places, distance, GPS accuracy limit, "app required" | No (owner screen, `attendance.manage`) |
| Who receives which alert (`app_push_rules`) and the alert wording | No |
| Widget figures, who may see them, the owner's cash/card/credit split | No (server decides on every refresh) |
| New widget on the same data | Probably no (the engine is the Edge Function; a new *layout* is native) |
| New native permission, new widget layout, new plugin, Capacitor or Firebase upgrade, new icon | **Yes** |

Android never installs an update silently from a downloaded APK: the person taps Install and confirms. Keep the version number rising (the workflow uses the run number as `versionCode`).

## 3. Layout in this repository

The plan's conceptual `android-native/` folder is not needed: Capacitor already separates the native project, and the Java sits in it. The shell has **its own `package.json`** so the web CI, lint, formatter and `npm ci` are not affected. The generated Gradle project (`android-app/android/`) is **not committed**: it holds binary files and is reproducible, so `scripts/setup.sh` recreates it from Capacitor 8.6.2's template plus `overlay/`. To work on it locally: `cd android-app && pip install pillow && bash scripts/setup.sh`, then open `android/` in Android Studio.

```
android-app/
  package.json, capacitor.config.json   the shell's settings (opens https://dua.duapharma.com)
  www/index.html                        a stub; the app never uses it online
  overlay/app/                          OUR native code and resources (the only native files committed)
    build.gradle, src/main/AndroidManifest.xml
    src/main/java/com/duapharma/dua/
      MainActivity.java                 registers the plugin
      DuaDevicePlugin.java              install id · location + mock flag · widget secret storage
      TodayWidgetProvider.java          draws the widget
      TodayWidgetWorker.java            fetches the figure every 15 min and on tap
      WidgetScheduler.java, WidgetStore.java   scheduling · encrypted storage
    src/main/res/                       widget layout, notification icon, network and backup rules, strings
  scripts/setup.sh                      builds android/ = Capacitor's pinned template + overlay + icons (android/ is not committed)
  scripts/make-icons.py                 Dua launcher icons and splash from assets/icon-512.png
  scripts/check-shell.mjs               consistency check (runs without the Android SDK)
js/core/native.js                       web side of the bridge (push registration, widget secret, sign-out cleanup)
js/modules/manager/{ui,data,domain}/attendance*.js    Attendance page
supabase/migrations/0110_mgmt_attendance.sql          attendance (Manager range, as MODULES.md §8.3 said)
supabase/migrations/1401_app_devices.sql              devices, push rules, widget (new range 1400–1499, prefix app_)
supabase/functions/notify-push/, widget-today/, _shared/fcm.ts, _shared/widget.ts
.github/workflows/android-build.yml
```

## 4. Attendance

**Rule: the phone reports, the server decides.** The app sends latitude, longitude, accuracy and Android's "mock location" flag. `mgmt_attendance_check_in` measures the distance to the nearest active place and refuses, in this order: not from the app (when required), mock location, GPS accuracy worse than the limit, no place set, outside the place, "already in" / "not in". Check-in and check-out must alternate (a forgotten check-out stops blocking after 24 hours, so night shifts work).

- Every attempt is kept (`mgmt_attendance`, append-only), including refused ones, with the reason and the distance.
- The owner gets a push for **mock location** and **outside** attempts (once per person per day per reason; the alert carries no name or place).
- Staff see only their own last 24 hours. Only `attendance.view_all` sees everyone.
- Permissions: `attendance.check_in` (staff), `attendance.view_all`, `attendance.manage` (owner). **No role preset carries any of them** (the contract and the core tests require the owner to approve presets). Give `attendance.check_in` to each person in Users & Access, or add a `role_permissions` row in a new migration to make it a role default.
- **Honest limit:** this stops standing outside the shop and casual fake-GPS apps that Android flags. A rooted phone that hides the flag, or someone with a friend holding their phone at the shop, is not stopped. Stronger proof would need Play Integrity, which is a later project.
- Setting the place: open Manager → Attendance on the phone while standing in the pharmacy → Add a place → "Use my location now" → set the distance (100 m is a sensible start; indoor GPS can be off by 30–60 m).

## 4b. Automatic attendance (Phase 4 of 8 built; recording is OFF until the owner switches it on)

Goal: staff do not open Dua or press a button; their phone notices arrival and departure and the server records them. **Rule, as everywhere: the phone reports, the server decides.** The owner has a switch (Attendance → Places and limits → "Record arrivals and leaving automatically", migration 1403, off by default). While it is off, phones only list what they detect ("Test mode"); nothing is recorded.

- **Detection (Phase 3).** After sign-in, Dua asks the server for the active places (`mgmt_attendance_my_site`: places, stay time, accuracy limit, the switch) and hands them to the phone (`DuaDevice.startAutoAttendance`). The phone registers one Google Play services geofence per place: **DWELL** (stayed inside for the stay time, default 120 s, owner-set 30–600 s) and **EXIT**. Google keeps watching while Dua is closed and the screen is locked. The Attendance page asks the server again when it opens, on "Check again" and after the owner saves, so a place added later reaches the phone without restarting Dua. A staff phone only learns of a changed place when that person opens Dua.
- **From detection to attendance (Phase 4).** With the switch on, a detection becomes work for WorkManager (survives the app closing and a restart):
  - *Arrived* (DWELL): take a **fresh high-accuracy location** (the geofence's own location is often only about 100 m accurate; the exit in the first test was 13 m, the arrivals about 100 m). Inside the place and accurate enough → queue an **in**. Not good enough → look again after 1, 2, 4, 8 minutes (5 tries); on the last try the event is sent anyway so the server records the refusal and the owner can see it.
  - *Left* (EXIT): wait the stay time, then take a fresh location. Still outside → queue an **out**, stamped with the time the phone left. Back inside (a flicker at the edge, or they returned) → **cancelled, nothing is sent**. A new arrival also cancels a pending leaving.
  - Time on the record: the moment the phone confirmed it (arrival = after the stay time inside; leaving = when the phone left).
- **Why a device key.** While Dua is closed the web login does not exist. So, like the widget, the phone gets its own secret (`app_device_attendance_enroll`, stored only as a SHA-256 hash; the phone keeps it in encrypted storage, pinned to our own `attendance-event` function). It can do one thing: report an arrival or a leaving. It is issued only when the switch is on, replaced when asked again, cleared when the phone changes hands, and **checked against the person's current `attendance.check_in` on every event** (lose the right → the next event is refused 401 and the phone stops).
- **What the server does with an event** (`app_attendance_event`, service role only, behind the Edge Function `attendance-event`): measures the distance itself; an **in** must be inside the place, an **out** must be outside (the opposite of the manual check-out); refuses a mock location, weak GPS, no place, wrong side (these appear to the owner as refused attempts, marked "Automatic"; a mock location also alerts the owner); **ignores** harmless repeats (an in while in, an out while not in, anything older than the last recorded event, anything over a day old or in the future) and keeps them in the history; never records the same **event id** twice (a phone that did not get the answer sends it again and gets the same answer). People are handled one at a time (advisory lock). A recorded event is an ordinary `mgmt_attendance` row with source `auto`, so every page and the night-shift handling work unchanged. Every event, whatever the outcome, is kept in `mgmt_attendance_auto_events` (append-only).
- **Offline.** Events wait in an encrypted queue (50 at most) and are sent when there is a network (WorkManager with a network constraint and growing wait; the 15-minute check also sends). The page shows how many are waiting.
- **Keeping it alive.** Android forgets geofences when the phone restarts, when Dua is updated, and when location is switched off. `BootReceiver` registers them again; `AttendanceWatchdogWorker` runs every 15 minutes (notices a lost permission, location off, or "Restricted" background use, tells the person once, registers again when fixed and once a day). Registering again while the person is inside produces one more "arrived"; the server ignores it as "already in" (but if the person checked out by hand and is still inside the place when a re-registration happens, it would record an arrival).
- **What the person must allow.** Precise location, location switched on, and location **"Allow all the time"**; Dua must not be "Restricted" in the battery settings ("Unrestricted" recommended). The page shows each item with a button that repairs it.
- **A quiet anchor, not an engine (`AttendanceKeepAliveService`).** Geofencing stays the engine. While a phone is set up (has a key), recording is on and nothing is wrong with its tracking (`AttendanceLogic.keepAliveWanted`), Dua runs one foreground service of the *location* type whose only job is to show a minimised notification, **"Dua is active"**, so cleaners on Tecno, Infinix, Oppo and Vivo phones are less likely to kill the app. It polls no location and holds no wake lock. Its channel `dua_attendance_keepalive` is new and `IMPORTANCE_MIN` (silent, no status-bar icon; the existing `dua_attendance` channel was created as default importance, and Android never lets an app lower a channel's importance afterwards). `START_STICKY`; `ServiceCompat.startForeground` with the location type (permissions `FOREGROUND_SERVICE` and `FOREGROUND_SERVICE_LOCATION`; minSdk 24 is fine because the type is ignored before Android 10). The notice is not removable by swiping and goes away when automatic attendance is switched off, a problem appears (the red strip and the existing "off" notification take over), or the person signs out.
  - **Started from** `startAutoAttendance` (Dua open), `BootReceiver` (restart and app update) and the 15-minute check. **Stopped by** `stopAutoAttendance` and by every check that finds attendance no longer wanted.
  - **A refused start never crashes anything.** Every start is wrapped (`ForegroundServiceStartNotAllowedException` from Android 12, `SecurityException`, missing/invalid service type). A refusal is written to the phone's journal as *Could not show "Dua is active"* (at most once every 6 hours, so the 15-minute check cannot flood it), and attendance carries on exactly as before.
  - **What the rules say (read, not yet seen on a phone).** Android 15 forbids starting a foreground service from `BOOT_COMPLETED` only for the types camera, data sync, media playback, media projection, microphone and phone call; *location is not in that list*. Android 12+ lets `BOOT_COMPLETED`, `MY_PACKAGE_REPLACED`, geofence events, high-priority push and apps excluded from battery optimisation start foreground services from the background, but a plain WorkManager worker is **not** exempt, so the start from the 15-minute check may be refused on some phones (it is only a retry; the other two start points are exempt). From Android 14 a *location*-type service also needs the app to hold location access while it starts; the documentation is not explicit about starting one at boot with "Allow all the time". Whether Tecno, Infinix, Oppo and Vivo phones accept the start after a restart is exactly what test steps 13 to 15 in §10 settle. If a phone refuses, the journal says so and the geofence still works.
  - A phone with an older APK has no service and shows no notice; nothing about it changes (no new plugin method is involved).
- **Phone makers still matter.** Google may delay a transition by a minute or two, and some phone makers (Xiaomi, Oppo, Vivo, Huawei, Samsung "sleeping apps") can still stop background apps unless the person allows autostart or removes Dua from battery saving. The journal and the 15-minute check show whether it works on a given phone.
- **Sign-out and lost permission** wipe the places, the key, the queue and the journal and cancel pending work (`stopAutoAttendance`). **Inside the app, the header's Sign out button is hidden for people who hold `attendance.check_in` and are not the owner** (`signOutHidden` in `js/core/native.js`, used by `js/core/shell.js`), because signing out wipes automatic attendance on that phone. The owner keeps it, and so does the website. Forced sign-outs (disabled account, expired session, failed two-step setup) have their own buttons on the signed-out screens and are unaffected. The owner can still remove a phone's *iPhone* in Manager > Attendance; **there is no owner action to revoke an Android phone yet** (proposal in `docs/modules/android.progress.md`).
- **Radius.** Google recommends 100 m or more for reliable geofences; the database allows 20–2000 m.
- **Not built yet:** Phase 5 remainder (a staff phone fetching a changed place while Dua is closed; richer audit screens), Phase 7 real-phone test matrix, Phase 8 release. (Phase 6, owner alerts and health, is §4c.)

## 4c. Tracking health and owner alerts (Phase 6 of 8)

Automatic attendance cannot be made impossible to switch off: on a personal phone the person can always turn location off, take away "all the time", restrict Dua's battery use, force-stop or uninstall it, or sign out. There is **no opt-out tick in Dua** (the owner's switch applies to everyone with `attendance.check_in`). What Phase 6 guarantees is that it **cannot be switched off silently**, and that staff are **never blocked**: they keep using Dua as normal.

- **The phone reports every 15 minutes** (`AttendanceWatchdogWorker` → `AttendanceSender.reportHealth` → Edge Function `attendance-health`, same device key as the events; the address is derived from the pinned events address, so the key can only go to our own functions). It sends only the problem it found (`no_precise_location`, `location_off`, `no_background_location`, `background_restricted`, `not_registered`, or none) and how many events are waiting. **No location is sent.** The report is made after the watchdog's own repair attempt, so it states the final situation.
- **Server (migration `1404`).** `app_attendance_health` (service role only) stores the state on the device and, **while recording is on**, writes every *change* to `mgmt_attendance_tracking_log` (append-only) and alerts the owner (`attendance.tracking_off`, one alert per person, problem and day while unread). While recording is off the state is stored for the owner to see but nothing is logged or alerted. `attendance_health_check` (pg_cron, every 15 minutes) finds (a) a phone that **stopped reporting** for an hour between 07:00 and 22:00 Pakistan time (this is how force-stop, uninstall, sign-out, a dead battery or a switched-off phone show up; only phones that have reported at least once, so an older app is shown as "no report yet", not "silent"), (b) tracking that is **still off** (a reminder once a day once the first alert is read), (c) a check-in **open for more than 14 hours** (`attendance.checkout_missed`; works for manual and automatic check-ins). Those alerts carry dates only, never a name or place. **Arrival alert (migration `1408`, applied 29 Nov 2026):** the one exception, below.
- **Owner page.** "Who is at work" (at work now, since when, automatic or manual, and each phone: tracking works / which problem / last report / events waiting / no phone set up / no report yet), and under the day's records "Times a phone was not tracking" (from–to, or "still not tracking"), so a gap is never mistaken for "no events". Needs `attendance.view_all`.
- **Staff.** A red strip across the top of Dua ("Attendance is not being recorded" + the one thing to fix) for people with `attendance.check_in` on a phone with recording on; it links to Attendance and disappears by itself when fixed. The existing Android notification stays. Nothing is blocked.
- **Honest limits.** A phone left at the pharmacy, a second phone, or a faked location cannot be told from the real thing by Android location alone (the mock flag catches casual cases). A phone switched off at night is not reported. Battery-saver restrictions on some makers (Xiaomi, Oppo, Vivo, Huawei, Samsung) can still stop a phone from reporting; that shows up as "gone quiet". Push for a check-out is not sent (the owner page shows it); the arrival push is described next.

### Arrival push to the owner (migration `1408`; applied to the live project by hand on 29 Nov 2026; `1408` is in the live registry. Whether the deployed `notify-push` carries the arrival text was not verified, KI-10)
- An `AFTER INSERT` trigger on `mgmt_attendance` (`attendance_arrival_alert`) calls `notify_owner('attendance.checked_in', …)` for every **accepted check-in** (automatic, manual and iPhone alike). Refused attempts and check-outs raise nothing. The title is "Dua: Name arrived 09:02" and the text "Name arrived at 09:02 (29 Nov)", with the time in Asia/Karachi. The existing default push rule sends it to every phone of the owner (`notifications.view`); staff phones do not get it. Each arrival has its own notification (the phone's `tag` includes the alert id), so two arrivals a minute apart do not replace each other on the owner's screen.
- **It can never block attendance.** The trigger catches every error and only writes a warning; a failing alert function still lets the check-in be recorded (tested). Dedupe key `attendance.checked_in:<attendance id>`.
- **Decided by the owner (D-72, 29 Nov 2026):** this is the first alert that carries a person's **name**. The old rule "alerts carry no names" existed because ntfy was a public topic; delivery is now private Firebase to registered owner phones, so the owner may make an exception, like closing and audit. Risk to know: the retired `notify-ntfy` function shares the message code, so if it ever ran again, arrival names could go to the public ntfy topic. The owner deleted it live on 29 Nov 2026, but its source is still in the repository (KI-9): after merging, check that it was not deployed again.
- Cost to know: every arrival is also a row in the bell and in Tools > Alerts (older ones fold away there).

## 5. Notifications (ntfy retired, Firebase instead)

Firebase Cloud Messaging is free with no message limit and no extra app on the phone. The flow is unchanged for modules: they call `notify_owner(...)`; rows land in `notifications`; a sender delivers them. Only the sender changed.

- **Who receives what** is the table `app_push_rules` (default: every alert goes to the owner / anyone holding `notifications.view`). Add a rule from SQL or `app_push_rule_set` (needs `settings.manage`), e.g. send closing alerts to people holding `closing.review`. No APK change.
- **Which phones**: `app_devices` (one row per install, created when the person signs in inside the app and allows notifications; removed at sign-out). A push address Firebase reports as dead is switched off automatically.
- **Alerts raised while no phone is registered** are recorded as *failed* with the reason "no device is registered", visible in the Cover's "Needs attention" and the Tools tab. They are never silent.
- **Privacy change to be aware of:** ntfy went through a public server; Firebase goes through Google. The message text is the same as before (closing and audit alerts carry the figures the owner approved in D-62 to D-64). If you would rather not send figures to Google, switch those alerts to the generic wording in `supabase/functions/_shared/ntfy.ts`.
- While the app is **open in the foreground** Android does not draw a tray notification for these messages (the Cover already shows the alert). In the background or closed, it does.

## 6. Today's Sale widget

Shows today's Candela total (Pakistan business day), "Updated 14:07", and for the owner the cash / card / credit split. Tap the figure to refresh, tap the title to open Dua. Android limits background refresh to every 15 minutes; Candela itself syncs hourly, so the widget is as live as the data is.

- **Who sees it**: the owner (`candela.view`) and anyone holding `candela.today_total` (the same key as the status-bar number). Staff get one number only, never the split.
- **Not "transaction count":** Candela's daily summary has no overall bill count (only credit receipts), so the widget does not show one. Adding it needs a feed change first.
- **How it signs in without the web login:** when the person opens the app, the web app asks the server for a random per-device secret (shown once, stored on the server only as a SHA-256 hash, kept on the phone in Android Keystore-encrypted storage). The widget sends that secret to `widget-today`; the database re-checks the person's **current** permissions on every call. Revoke the permission, disable the person, sign out, or sign in as someone else on the phone, and the widget stops at once. (It does not reuse the web token because Supabase rotates refresh tokens, so a widget renewing it would sign the person out of the app.)
- **Exception to MODULES.md rule 9** ("never cache sales totals on a staff phone"): the widget keeps the last figure in encrypted storage so it is not blank offline. It is wiped at sign-out and whenever the server refuses the secret. This is the one deliberate exception, and it exists because showing the figure on the home screen is the feature.

## 6b. Google's barcode scanner (audit counting and the Barcode centre)

Inside the app the audit scanner opens **Google's own scanner** (ML Kit code scanner, through the plugin `@capacitor-mlkit/barcode-scanning`, pinned in `android-app/package.json`). It focuses, zooms and reads by itself. In a browser, and whenever Google's scanner cannot run, the web camera scanner is used exactly as before.

- **How it is chosen** (`js/modules/audit/ui/scanner.js`, `js/core/googleScan.js`): when the dialog opens it asks whether the app's `BarcodeScanner` plugin is there and Google's scanner module is on the phone. Yes → Google's full-screen scanner opens; one code comes back and goes through the same cleaning and acceptance as a typed one (`cleanBarcode`, `isValidBarcode`, `normalizeFormat`). No → the web camera. If Google's scanner throws, the web camera takes over for the rest of that dialog. An older APK without the plugin simply keeps the web camera.
- **No camera permission** is added: the scanner screen belongs to Google Play services. The permission list in `check-shell.mjs` is unchanged and the check fails if `CAMERA` appears.
- **First use:** the manifest asks Google Play services to download the scanner module when Dua is installed (`com.google.mlkit.vision.DEPENDENCIES = barcode_ui`). If it has not arrived yet, the web camera is used and the app asks for the module again (once per run), so a later scan uses Google's.
- **What changes in the read rules:** Google's scanner returns a code only when it is sure, so the web camera's "same value twice" gate is not applied to it. Everything after the read (a scan only finds an item, quantity typed by the person, AUD-4/AUD-5) is unchanged.
- **Closing Google's scanner** leaves the dialog open with *Scan again* and the typed field. The page being hidden and shown around Google's scanner does not reopen it.
- **Formats:** EAN-13, EAN-8, UPC-A, UPC-E, Code 128, Code 39, ITF, QR (the same set as the web scanner).
- **Needs a new APK** (new plugin and manifest entry). Until the new APK is installed the web camera is used. Nothing needs the owner's attention on the server.
- **Not tested on a phone yet.** Phone test: Audit > count > Scan an item on a phone with the new APK: Google's scanner opens, a medicine box is read, the item is found; close it without scanning → *Scan again*; in the website (not the app) the web camera still opens.

## 7. Gmail

Google blocks its sign-in inside an app's embedded browser, so **Send via Gmail is hidden in the APK** (`gmailAvailable()` in `js/core/gmail.js`; recognised by the native flag or the `DuaAndroid/` user-agent marker). It is unchanged on the website. "Copy", "Print" and the plain Email button still work.

## 8. Setup checklist (one time, in this order)

1. **Firebase** (free): console.firebase.google.com → create a project → add an Android app with package name `com.duapharma.dua` → download `google-services.json`.
2. **Service account**: Firebase → Project settings → Service accounts → *Generate new private key* (a JSON file).
3. **Supabase secrets** (Dashboard → Edge Functions → Secrets): `FCM_SERVICE_ACCOUNT` = the whole JSON from step 2. `NOTIFY_DRAIN_SECRET` and `OPS_REPORT_SECRET` already exist.
4. **Apply migrations** `0110` and `1401` to the live project (the owner applies migrations; do not re-run earlier ones).
5. **Deploy the Edge Functions** `notify-push` and `widget-today` (both with JWT verification off; `supabase/config.toml` records that).
6. **Signing key** (once, keep the file and passwords safe; losing them means users must uninstall to update): `keytool -genkeypair -v -keystore dua.keystore -alias dua -keyalg RSA -keysize 2048 -validity 10000`. Back it up somewhere other than GitHub.
7. **GitHub secrets**: `FIREBASE_GOOGLE_SERVICES_JSON_B64` (`base64 -w0 google-services.json`), `ANDROID_KEYSTORE_B64` (`base64 -w0 dua.keystore`), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
8. **Build**: Actions → *Android APK* → Run workflow on `main` (or push a tag `android-v1.0.0` on a `main` commit to also create a Release). Download `dua-<version>.apk` and its `.sha256`.
9. **Install** on one phone (allow "install unknown apps" for the browser/file app). Open it, sign in, allow notifications and location.
10. **Check on that phone** (§10), then roll out.

### Cutting over from ntfy (only after step 9 shows one registered device)

1. Point the cron job at the new sender (run in the SQL editor; no secret appears in it):
   ```sql
   select cron.alter_job(
     (select jobid from cron.job where jobname = 'notify-drain'),
     command := $job$
       select net.http_post(
         url := (select decrypted_secret from vault.decrypted_secrets where name = 'ops_function_base_url') || '/notify-push',
         headers := jsonb_build_object('Content-Type', 'application/json', 'x-ops-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'notify_drain_secret')),
         body := '{"action":"drain"}'::jsonb, timeout_milliseconds := 10000)
       where exists (select 1 from public.notifications where status in ('pending', 'failed') and attempts < 5 and next_attempt_at <= now())
         and exists (select 1 from vault.decrypted_secrets where name = 'notify_drain_secret')
         and exists (select 1 from vault.decrypted_secrets where name = 'ops_function_base_url') $job$);
   ```
2. In `.github/workflows/backup.yml` change both `/notify-ntfy` calls to `/notify-push` (and `docs/RUNBOOK.md` §6 step 5).
3. Watch the Tools tab for a day. Once alerts arrive on the phone, remove `notify-ntfy` and the `NTFY_*` secrets in a separate change. **To roll back**, point the cron job back at `/notify-ntfy`; nothing else changed.

## 9. Security notes

- The APK opens only `https://dua.duapharma.com` (`allowNavigation`); cleartext, backup and web debugging are off. Only that site can call the native plugin.
- The widget secret and the Firebase service account never enter Git. `check-shell.mjs` fails the build if a `google-services.json` or keystore is in the tree, and the repo secret scanner still runs.
- A `google-services.json` holds Firebase's public client configuration, not a secret, but is kept out of the public repo anyway and written at build time.
- A site compromise would give an attacker the native plugin too (location, the widget secret). That is the cost of loading the live site, and the reason the web app's CSP and "no `innerHTML`" rules matter as much as they do.

## 10. Phone test script (do this before rollout)

1. Sign in as the owner. Allow notifications and location. Add the pharmacy place with a 100 m distance.
2. Sign in as a staff member who has `attendance.check_in`; check in while at the pharmacy → *Checked in*. Check out → *Checked out*.
3. Check in from outside the radius → refused with the distance; the owner receives "attendance attempt refused".
4. Turn on a fake-location app → refused as mock location.
5. Add the widget; tap the figure; compare it with the web Cover's Candela number. Staff widget shows one number; the owner's shows the split.
6. Remove the staff member's `candela.today_total` → within 15 minutes (or on tap) the widget stops showing a figure.
7. Raise a test alert (finish a test closing, or `select public.notify_owner('closing.submitted', '{}'::jsonb)`) → the phone shows it within about a minute, with the app closed.
8. Sign out → the widget goes blank and the phone receives no more of that person's alerts.
9. Open Reports → no *Send via Gmail* button inside the app; present on the website.
10. **Automatic attendance, detection (switch off).** Add the pharmacy place. On a staff phone with `attendance.check_in`, open Manager → Attendance in the app: the *Automatic attendance* card should say *Watching the pharmacy* once precise location and "all the time" are allowed (follow the buttons). Walk beyond the distance and stay out the stay time plus a few minutes with the screen locked and Dua closed: *Left* appears; walk back and stay: *Arrived*. Restart the phone and repeat. Switch location off: within about 15 minutes a notification says automatic attendance is off. (Nothing is recorded while the switch is off.)
11. **Automatic attendance, recording (switch on).** The owner ticks "Record arrivals and leaving automatically" and saves; open Dua once on the staff phone and press *Check again* (the phone gets its key). Then, with Dua closed and the screen locked: walk out, stay out the stay time plus a few minutes → the journal shows *Check-out recorded* and the owner's records show an Out with the source Automatic; walk back in and stay → *Check-in recorded*. Also try: step out for under the stay time and return → *Leaving cancelled*, no out recorded; switch on aeroplane mode, leave, wait, switch it off → the page shows an event waiting, then recorded; check in by hand while at the pharmacy, then walk in/out → no duplicate.
12. **Tracking health (Phase 6, recording on).** On the staff phone switch location off → within about 15 minutes the red strip shows in Dua and the owner gets "staff tracking is off"; the owner page lists that person with "Location is switched off". Switch it on again → the strip goes and the owner page says "Tracking works" and shows a gap with from–to times. Force-stop Dua (Settings → Apps) in the daytime → within about an hour the owner page says "Phone has gone quiet" and an alert arrives. Leave a test check-in open for more than 14 hours → "check-out missing" alert.
13. **The quiet notice (install over run10 with the same signing key).** Install the new APK over the old one on a staff phone that already has automatic attendance. Open Dua once online (the phone picks up the recording switch and the notice). Pull down the notification shade: **"Dua is active"** is there, **without a sound, a vibration or a status-bar icon**, and it cannot be swiped away. Switch recording off (owner, `mgmt_attendance_auto_set`) and open Dua: the notice goes. Switch location off: within 15 minutes the notice goes and the old "automatic attendance is off" notice comes. Repair it: the notice comes back.
14. **Survival.** With the notice showing: restart the phone and wait a few minutes (without opening Dua) → "Dua is active" returns. Swipe Dua out of the recent apps → it stays (or returns within about 15 minutes). Switch on battery saver and lock the screen for 30 minutes → still there, and the arrival test still works. Repeat 13 and 14 on a **Tecno or Infinix** and on an **Oppo or Vivo** phone. If a phone does not show the notice after a restart, open Dua's journal: a line *Could not show "Dua is active"* with the reason says why; send that to the developer. Attendance must work either way.
15. **Owner push.** With recording on and the owner's phone in the pocket: a staff member arrives (stays inside the stay time) → within about a minute the owner's phone shows "Dua: Name arrived 09:02". A manual check-in and an iPhone arrival give the same push. A refused attempt and a check-out give none. (Needs `notify-push` redeployed first: merge this branch.)
16. **Sign-out button.** On a staff phone (has `attendance.check_in`, not the owner) open Dua: there is **no Sign out** button in the top bar. On the owner's phone it is there. In a browser on a computer it is there for everyone. Disable a test staff account in Users & Access → the phone shows the "disabled" screen with its own *Back to sign in* button.

## 11. Not built yet (next)

- An in-app "a newer APK is available" prompt (needs a small remote setting and a download link; Android will still ask the person to confirm).
- Play Integrity for attendance, if cheating becomes a real concern.
- A screen for push rules (they are SQL / `app_push_rule_set` for now).
- A bill count on the widget (needs the Candela feed to carry it).
- iOS: not planned for the Android app; automatic iPhone attendance uses Apple Shortcuts instead (`docs/IPHONE_ATTENDANCE_DESIGN.md`).
- An owner action to remove or revoke an **Android** phone in Manager > Attendance (proposal in `docs/modules/android.progress.md`; asked before building).

## 9. Inventory Lookup (third app, documented 11 Dec 2026)

`inventory-lookup/` is a standalone Flutter app (`pubspec.yaml`, one source file `lib/main.dart`, built by `.github/workflows/inventory-lookup-build.yml`; tags `inventory-v*` publish a signed APK to a GitHub Release). It is **not** part of the Capacitor shell. It signs in through the same `staff-login` Edge Function (username and 4-digit PIN), keeps only the refresh token in the phone's secure storage (`flutter_secure_storage`), refreshes through Supabase Auth, and calls two database functions with the person's token: `inventory_search` and `inventory_product_detail`. It carries the project URL and the publishable key, which are public by design; access is limited by row-level security and the person's `inventory.search` / `inventory.view` rights. It uses the Dua release signing secrets and needs no Firebase secret. Status: builds in CI; **no unit tests and no device acceptance recorded**.

