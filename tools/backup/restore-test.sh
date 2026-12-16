#!/usr/bin/env bash
# Restore a backup into a SEPARATE database and prove it matches what was backed up (Foundation F7 restore drill).
# Usage: restore-test.sh BACKUP.tar.age AGE_IDENTITY_FILE TARGET_DB_URL
#        restore-test.sh BACKUP.tar.gpg -               TARGET_DB_URL   (passphrase in the environment variable BACKUP_PASSPHRASE)
#   MODE=local     (default) an empty plain Postgres; creates the Supabase roles it needs
#   MODE=supabase  a fresh, empty Supabase project: auth rows first (data only), then public + migrations
#                  (clears the starter objects a new project ships in `public`; skips the default-privilege rules a hosted project may not set)
# It refuses to touch the live project, and prints names and PASS/FAIL only, never row values.
set -euo pipefail
umask 077
BACKUP="${1:?backup file}"; IDENT="${2:?age identity file}"; TARGET="${3:?target db url}"
MODE="${MODE:-local}"
BLOCK="${PROD_REF_BLOCK:-sdsynzsflubdxnelgthh}"
case "$TARGET" in *"$BLOCK"*) echo "REFUSING: the target looks like the live project" >&2; exit 2;; esac
HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
case "$BACKUP" in
  *.tar.age) age -d -i "$IDENT" "$BACKUP" | tar -C "$WORK" -xf - ;;
  *.tar.gpg) : "${BACKUP_PASSPHRASE:?set BACKUP_PASSPHRASE for a .tar.gpg backup}"
             gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 -d "$BACKUP" 3<<<"$BACKUP_PASSPHRASE" | tar -C "$WORK" -xf - ;;
  *) echo "unknown backup file type" >&2; exit 2 ;;
esac
[ -s "$WORK/dua.dump" ] && [ -s "$WORK/manifest.txt" ] || { echo "FAIL: backup is missing its dump or manifest" >&2; exit 1; }

empty=$(psql "$TARGET" -qAtX -c "select count(*) from information_schema.tables where table_schema = 'public'")
[ "$empty" = "0" ] || { echo "REFUSING: the target's public schema is not empty" >&2; exit 2; }

# A fresh Supabase project ships a starter function in `public` (rls_auto_enable) that the backup also contains, so clear the schema first.
# Safe: the check above proved it holds no tables, and the live project was refused at the top.
if [ "$MODE" = "supabase" ]; then
  psql "$TARGET" -qAtX -v ON_ERROR_STOP=1 -c "drop schema public cascade; create schema public"
fi

# A scratch target already has a public schema (and maybe an old registry): do not re-create those, and start the registry clean.
psql "$TARGET" -qAtX -v ON_ERROR_STOP=1 -c "drop schema if exists supabase_migrations cascade"
pg_restore -l "$WORK/dua.dump" > "$WORK/all.list"
if [ "$(psql "$TARGET" -qAtX -c "select count(*) from pg_namespace where nspname = 'public'")" != "0" ]; then
  grep -v -E '^[0-9]+; [0-9]+ [0-9]+ SCHEMA - public( |$)' "$WORK/all.list" > "$WORK/use.list"
else
  cp "$WORK/all.list" "$WORK/use.list"
fi

if [ "$MODE" = "local" ]; then
  psql "$TARGET" -qAtX -v ON_ERROR_STOP=1 -c "do \$\$ begin
    if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
    if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if; end \$\$"
  pg_restore --no-owner --exit-on-error -L "$WORK/use.list" -d "$TARGET" "$WORK/dua.dump"
else
  # Supabase: the new project already has its own auth schema, so load the auth rows first (data only), then the app schemas.
  # The registry schema was dropped above and the -n filter does not re-create it.
  psql "$TARGET" -qAtX -v ON_ERROR_STOP=1 -c "create schema if not exists supabase_migrations"
  # The dump lists the auth tables alphabetically (identities before users), so load them in one session with foreign-key checks off.
  # Auth's own migration table is skipped (the new project has it). Clearing the auth tables first makes a re-run after a failed attempt safe.
  pg_restore -l "$WORK/dua.dump" | grep 'TABLE DATA auth ' | grep -v ' schema_migrations ' > "$WORK/auth.list"
  authtables=$(awk '{print "auth." $7}' "$WORK/auth.list" | paste -sd, -)
  psql "$TARGET" -qAtX -v ON_ERROR_STOP=1 -c "truncate $authtables cascade"
  { echo "set session_replication_role = replica;"; pg_restore --no-owner --data-only -L "$WORK/auth.list" -f - "$WORK/dua.dump"; } | psql "$TARGET" -qX -v ON_ERROR_STOP=1 > /dev/null
  # A hosted project's postgres role may not set default privileges for supabase_admin; each object's own grants are still restored.
  grep -v -E 'DEFAULT ACL.*supabase_admin' "$WORK/use.list" > "$WORK/use2.list"; mv "$WORK/use2.list" "$WORK/use.list"
  pg_restore --no-owner --exit-on-error -L "$WORK/use.list" -n public -n supabase_migrations -d "$TARGET" "$WORK/dua.dump"
fi

psql "$TARGET" -qAtX -v ON_ERROR_STOP=1 -f "$HERE/manifest.sql" | grep -v '^$' | sort > "$WORK/restored.txt"
sort "$WORK/manifest.txt" > "$WORK/expected.txt"
fail=0
while IFS='|' read -r name rows md5; do
  got=$(grep -F "$name|" "$WORK/restored.txt" | head -1 || true)
  if [ "$got" = "$name|$rows|$md5" ]; then echo "PASS  $name"; else echo "FAIL  $name"; fail=1; fi
done < "$WORK/expected.txt"
extra=$(cut -d'|' -f1 "$WORK/restored.txt" | sort | comm -13 <(cut -d'|' -f1 "$WORK/expected.txt" | sort) - || true)
[ -z "$extra" ] || { echo "FAIL  unexpected extra items in the restored copy:"; echo "$extra"; fail=1; }
[ "$fail" = "0" ] && echo "RESTORE VERIFIED" || { echo "RESTORE FAILED" >&2; exit 1; }
