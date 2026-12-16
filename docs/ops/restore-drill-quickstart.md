# Restore drill: short guide

**Last done:** 16 Dec 2026, passed, with the one-tap button (earlier, 15 Dec 2026, by hand from an Android phone). **Repeat at least every quarter** (next by 15 Mar 2027); the owner's calendar reminds on the 15th of every month. Allow about 30 minutes. Detail and background: `docs/RUNBOOK.md` §6.

**You need:** the backup passphrase (password manager; for a `.tar.age` backup the key file instead), a Supabase account, and either a computer with `gpg`, `psql` and `git`, or an Android phone with **Termux from F-Droid** (not the Play Store version).

## Easiest: one tap (after the one-time setup in RUNBOOK §6)

Open the app, **Tools**, **Backups**, **Restore test**, tap **Run restore test now**. Wait about 10 minutes; the result appears on the page and in the records. Nothing else to do. Use the manual steps below only if the button is not set up, fails for a reason you need to dig into, or the newest backup is key-locked.

## Manual steps (phone or computer)

1. **Make a scratch project.** Supabase, New project, name it `DuaPharmaPlus-Restore`, leave it empty. Click **Connect** and copy the **Session pooler** string (port 5432, host ends `pooler.supabase.com`). Put the database password in and write any `@` in it as `%40`. Never use the live project.
2. **Download the newest backup** from Drive, `Dua Backups/daily`, for example `dua-2026-12-14.tar.gpg`.
3. **Termux only, once:** `termux-setup-storage`, then `pkg update`, then `pkg install git gnupg postgresql tar`, then `termux-wake-lock`. Keep the phone plugged in and the screen on.
4. **Get the script:** `git clone https://github.com/sysalmanyasin/Dua` then `cd Dua`.
5. **Enter the secrets without echo** (paste, do not type; a stray capital or space gives "Bad session key"):
   ```
   read -s BACKUP_PASSPHRASE; export BACKUP_PASSPHRASE
   read -s TARGET; export TARGET
   ```
6. **Run it** (Termux downloads folder shown; on a computer use the file's real path):
   ```
   MODE=supabase bash tools/backup/restore-test.sh ~/storage/downloads/dua-2026-12-14.tar.gpg - "$TARGET"
   ```
   For a `.tar.age` backup use the key file in place of `-`. It takes a few minutes. **Success is a long list of `PASS` lines ending in `RESTORE VERIFIED`.** Any `FAIL` line means stop and look.
7. **Record it** so the Tools tab shows the drill. Preferred: the `curl` command in RUNBOOK §6 step 5. If it answers `unauthorized` (KI-22), open the Supabase **SQL editor on the live project** and run:
   `select public.backup_report('restore_drill','ok',current_date,null,null,null,null);`
8. **Clean up:** `unset BACKUP_PASSPHRASE TARGET`, delete the downloaded backup from the phone, and **delete the scratch Supabase project** (it holds a full copy of the data). Check the project name before deleting.

## If something goes wrong

| You see | Meaning | Do |
|---|---|---|
| `gpg: decryption failed: Bad session key` | Wrong passphrase (usually a typing slip) | Re-enter it by pasting. Test without a database: `gpg --batch --pinentry-mode loopback --passphrase "$BACKUP_PASSPHRASE" -d FILE \| tar -t \| head -3` should list `dua.dump`, `manifest.txt`, `meta.json` |
| `REFUSING: the target looks like the live project` | The string points at the real project | Use the scratch project's string |
| `REFUSING: the target's public schema is not empty` | The scratch project already has tables | Use a brand-new project |
| `COPY failed … violates foreign key` or `permission denied to change default privileges` or `schema "supabase_migrations" does not exist` | You have an old copy of the script (15 Dec 2026 and earlier) | `git pull`, or clone again, then clear the scratch project and rerun |
| `unauthorized` when recording | The ops secret in hand is not the stored one | Use the SQL step above, then see KI-22 |

## What the script does for Supabase (so it is not a surprise)

A new Supabase project already has its own login (`auth`) schema and a starter function in `public`. In `MODE=supabase` the script clears `public`, loads the auth tables in one session with foreign-key checks off (they are listed alphabetically in the backup), re-creates the `supabase_migrations` schema, skips default-privilege rules that a hosted project's `postgres` role may not set, and then restores `public` and the registry. It prints names and `PASS`/`FAIL` only, never row values. It refuses the live project.
