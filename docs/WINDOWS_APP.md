# Dua for Windows (desktop shell)

> Phase 1, written 19 Dec 2026. **Status: built and reviewed, not yet built on GitHub or installed on a PC.** The Rust code was checked against the Tauri 2.13 sources and the navigation rules are unit-tested, but nothing has been compiled for Windows yet. The first tag (below) is the first real build. Do not treat any "works" statement here as tested until the checklist in section 6 is ticked.

## 1. What it is

A small Windows program (`windows-app/`, Tauri v2) that opens the live site, **https://dua.duapharma.com/**, in its own window. It is the desktop twin of the Android shell (`android-app/`): the app contains no Dua screens, so a web change reaches every PC the moment the site is deployed. A new installer is needed only when the **native** part changes.

What the shell adds to the website:

| Feature | How |
|---|---|
| Opens only our own site | The window may show `https://dua.duapharma.com/` only. Every other link (and every pop-up) opens in the default browser. Look-alike addresses, other ports, `user@` tricks and `file:` / `javascript:` addresses are refused. Rules and tests: `windows-app/src-tauri/src/nav.rs`. |
| Tray icon | Open Dua, version line, Check for updates, Start with Windows, Quit. A left click opens the window. The close button hides the window to the tray; **Quit** really exits. |
| One copy only | A second start brings the running window to the front. |
| Start with Windows | Tick in the tray menu. A start at login goes straight to the tray (no window). |
| Auto-update | Signed updates from GitHub Releases, section 4. |
| Version visible | Tray menu line "Dua for Windows v1.0.0" and the tray tooltip. |
| Almost no permissions | The website gets **no** native commands at all (`capabilities/default.json` is empty and a CI check keeps it empty). The tray, updater, autostart and link opening are driven from Rust only. No file, shell or network access is granted to web content. |

Not in Phase 1: Gmail sending (Google's sign-in window would open in the browser and cannot hand its result back, so **Send via Gmail does not work in the Windows app yet**; the Android app hides it with the `DuaAndroid/` marker, a Windows marker is a small follow-up), offline start (with no internet the window shows the browser's error page), printing, scanner, notifications.

Windows 10 and 11, 64-bit. The installer fetches Microsoft's WebView2 if a PC lacks it (Windows 11 and updated Windows 10 already have it).

## 2. What needs a new installer, and what does not

| Change | New installer? |
|---|---|
| Any web screen, module, report, rule | No |
| Tray menu, window size, updater behaviour, icon, new native feature, Tauri or Rust upgrade | **Yes** (new tag) |

## 3. Setup, once (owner steps)

You need a Windows PC (or any computer with Node 22) for step 1, and the GitHub website for the rest.

1. **Make the updater key pair.** In a terminal:
   ```
   cd windows-app
   npm ci
   npx tauri signer generate -w dua-updater.key
   ```
   Choose a password when asked. This writes two files: `dua-updater.key` (**private, secret**) and `dua-updater.key.pub` (public). Never commit or share the private one (`*.key` is git-ignored). **Keep a copy of the private key file and the password in your password manager. If you lose either, installed PCs can never update again and everyone must reinstall by hand.**
2. **Add the two secrets.** GitHub → this repository → Settings → Secrets and variables → Actions → New repository secret:
   - `TAURI_SIGNING_PRIVATE_KEY`: the whole text inside `dua-updater.key`.
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: the password from step 1.
3. **Put the public key into the project.** Open `windows-app/src-tauri/tauri.conf.json`, find `"pubkey": "REPLACE_WITH_UPDATER_PUBLIC_KEY"` and replace the placeholder with the whole text inside `dua-updater.key.pub` (one long line). `main` is protected, so do this through a pull request (on the PR branch that adds the Windows app, use GitHub's pencil/edit button, commit to that branch, wait for green checks, merge). A release is refused while the placeholder is still there.
4. **Push the first tag** (after the pull request is merged):
   ```
   git checkout main
   git pull
   git tag win-v1.0.0
   git push origin win-v1.0.0
   ```
   The **Windows app** workflow runs (about 10 to 20 minutes), builds the installer, signs it and creates the release `win-v1.0.0` with `Dua_1.0.0_x64-setup.exe`, its `.sig` and `latest.json`. It then copies `latest.json` to the release named `windows-latest` (created automatically; **do not delete it**).
5. **Test on a Windows PC** with the checklist in section 6.

You can also run the workflow by hand (Actions → Windows app → Run workflow) **without** `publish` for a test build: nothing is released and the installer is kept as a download for 30 days.

## 4. How updates work

```
PC (Dua for Windows)  --reads-->  https://github.com/sysalmanyasin/Dua/releases/download/windows-latest/latest.json
                                   (version, installer address, signature)
```

- 20 seconds after the app starts, and then every 6 hours, the app reads `latest.json`. If the version is higher than its own, it downloads the installer quietly **and checks the signature against the public key inside the app**. A file that was not signed with your private key is thrown away.
- The tray entry then says **Restart to install vX**. Nothing is interrupted: the person chooses the moment. Clicking it closes the app, runs the installer in passive mode (a small progress bar, no questions, no administrator prompt) and starts the new version.
- "Check for updates" in the tray does the same check on demand and tells you the result in that entry.
- **Why a separate `windows-latest` release:** GitHub's own "latest release" link points at whichever release in the repository is newest, and this repository also publishes Android, Mail Routine and Inventory Lookup releases. The updater therefore reads one fixed address that only the Windows workflow ever changes.
- Installs for the current Windows user only (`%LOCALAPPDATA%`), so updates never ask for an administrator password.

## 5. Releasing a new version

1. Make the native change on a branch.
2. `cd windows-app && node scripts/bump-version.mjs 1.0.1` (changes the version in all five places that must agree, then run `node scripts/check-shell.mjs`).
3. Pull request, green checks, merge.
4. `git checkout main && git pull && git tag win-v1.0.1 && git push origin win-v1.0.1`.
5. Wait for the workflow to go green. Installed PCs find the update within 6 hours, or at once through tray → Check for updates.

The workflow stops with a clear message when the tag and the app version differ, when the public key is still the placeholder, or when `TAURI_SIGNING_PRIVATE_KEY` is missing.

## 6. Checklists

### First install (v1.0.0), on a Windows PC that has never had Dua

- [ ] Download `Dua_1.0.0_x64-setup.exe` from the release `win-v1.0.0` on GitHub.
- [ ] Run it. Windows may show "Windows protected your PC" (section 8): choose **More info**, then **Run anyway**.
- [ ] The installer finishes without asking for an administrator password; Dua opens and shows the sign-in page of https://dua.duapharma.com.
- [ ] Sign in as a staff member (username and PIN) and open two or three pages. Everything works as in a browser.
- [ ] Tray icon is present. Right click shows: Open Dua, "Dua for Windows v1.0.0", Check for updates, Start with Windows, Quit.
- [ ] Click the window's close (X): the window disappears, the tray icon stays. Left click on the tray icon brings it back.
- [ ] Start Dua a second time from the Start menu: no second window or icon appears; the existing window comes to the front.
- [ ] Tick **Start with Windows**, sign out of Windows and in again (or restart): Dua is in the tray with no window. Untick it again if you do not want it.
- [ ] Click any link that goes to another website (for example a link in a help text): it opens in the normal browser, the Dua window stays on Dua.
- [ ] Tray → **Check for updates** says "Up to date".
- [ ] Tray → **Quit** closes the program completely (check the tray and Task Manager).

### First auto-update (v1.0.1)

- [ ] Leave v1.0.0 installed. On your computer: bump to 1.0.1 (section 5), merge, push tag `win-v1.0.1`.
- [ ] The workflow is green. Release `win-v1.0.1` has the installer, `.sig` and `latest.json`; the release `windows-latest` has a `latest.json` that says `1.0.1`.
- [ ] On the PC, open Dua (or wait): after about a minute the tray entry shows **Restart to install v1.0.1** (or click Check for updates).
- [ ] Click it. A small progress window appears, Dua closes and reopens, no administrator prompt.
- [ ] The tray line now reads "Dua for Windows v1.0.1". Add/Remove Programs lists one Dua, not two.
- [ ] Start with Windows is still ticked if it was before.
- [ ] Negative test (optional, once): a build signed with a different key is refused. The update entry says "Update check failed" and the app keeps working.

## 7. Rollback

- **A web problem** (most problems): revert the web change on `main`; the live site is the app, so every PC is fixed at once. No installer is involved.
- **A bad installer release:** the updater only ever moves **up**. Fix forward: revert the native change, bump to the next number (for example 1.0.3), tag it. PCs on the bad version update to it. To stop the bad version spreading to more PCs while you prepare the fix, open the release `windows-latest` on GitHub and replace its `latest.json` with the one from the last good release (Edit release → delete the file → upload the good one).
- **One PC that must go back right now:** uninstall Dua (Windows Settings → Apps), then run the older installer from its release page. A reinstalled older version will update again to the newest unless `latest.json` was pointed back as above.
- Never delete the release `windows-latest` or the Windows releases while PCs depend on them.

## 8. The SmartScreen warning (the installer is not code-signed)

A "Windows protected your PC" screen appears when someone runs a **downloaded** installer from an unknown publisher. Choose **More info**, then **Run anyway**. It is expected, it is shown once per new installer file, and it fades as more people run the same file. Updates installed by the app itself do not normally show it. Updates are still safe: they are verified with your updater key, which is separate from Windows code signing. Removing the warning needs a paid code-signing certificate (or Azure Trusted Signing); that is a later decision and changes only the workflow and `tauri.conf.json`.

## 9. Security notes

- The private updater key exists only in GitHub secrets and your password manager. Only the public key is in the repository.
- The website cannot call anything native. If a future window needs a native command, it gets its own capability file listing exactly that command (see section 10).
- Content Security Policy and sign-in are those of the website itself (`index.html`); the shell changes neither. The shell's own local page is a plain "needs an internet connection" notice.
- Web content cannot reach the updater: the update flow starts from Rust only.

## 10. Built so Phase 2 and 3 can be added without a rewrite

Structure of `windows-app/src-tauri/src/`:

```
lib.rs         start-up wiring only
config.rs      fixed facts (address, window label)
nav.rs         the navigation lock (pure, unit-tested)
windows/       one file per window; mod.rs holds the shared show/hide helpers
tray.rs        tray icon and menu
updater.rs     signed updates
```

**Phase 2 (always-on-top widget: closing summary, lifetime sales, month target).** Add `windows/widget_window.rs` and `capabilities/widget.json` (window label `widget` only, and only the one command it needs); call its `create` from `lib.rs`. The widget is a **local** page (`windows-app/www/widget.html`) with a strict CSP. Data comes from a new Edge Function **`widget-summary`**, modelled on `widget-today` and the device-token pattern of the Gateway and Android widget:
- read-only: it returns three figures and nothing else;
- the app holds a random per-device token, the server keeps only its SHA-256 (revocable by deleting that device row; revoked, disabled and unknown tokens all answer 401);
- the token lives in the Windows Credential Manager, is read by Rust, and is never given to web content; Rust makes the request and hands the figures to the widget;
- the service-role key never leaves Supabase. The shell only ever knows the project URL and the device token.
- The database function behind it re-checks the person's current permissions on every call, as `app_widget_today` does. Its migration number goes in the `16xx`/`17xx` range with the `app_` prefix and a database test.

**Phase 3.** Each is a new Rust file plus, at most, one capability: receipt printing (a Rust command writing ESC/POS bytes to a named printer, or the web page's own print for A4), barcode scanner (keyboard-style scanners already type into the page; serial/USB ones need one command), desktop notifications (`tauri-plugin-notification` from Rust, fed by the same device-token style poll), offline cache (a local store in Rust; the web app's service worker and `js/shared/outbox.js` already cover part of it). Each addition is listed in this document and in `docs/KNOWN_ISSUES.md` if it has gaps.

## 11. Files

```
windows-app/
  package.json, package-lock.json   the shell's tools (only the Tauri command line); separate from the web app's
  www/index.html                    stub required by Tauri; never used online
  scripts/check-shell.mjs           consistency check (site address, empty permissions, versions, key, tag); runs in normal CI
  scripts/bump-version.mjs          sets the version in all places at once
  src-tauri/
    tauri.conf.json                 name, version, installer type, updater address and public key
    capabilities/default.json       deliberately empty
    Cargo.toml, Cargo.lock          Rust dependencies (locked)
    icons/                          made from assets/icon-512.png
    src/                            see section 10
.github/workflows/windows-release.yml   tags win-v* and manual runs
```
