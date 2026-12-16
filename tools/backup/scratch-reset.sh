#!/usr/bin/env bash
# Empties the SCRATCH Supabase project used by the restore test, before a drill and again after it, so no second copy of the data stays.
# Usage: scratch-reset.sh TARGET_DB_URL
# Safety: it refuses the live project, and it only acts on a database the owner has marked as scratch by creating the schema
# `dua_scratch` there once (see docs/RUNBOOK.md). Without that marker nothing is touched. Prints names and counts only.
set -euo pipefail
umask 077
TARGET="${1:?target db url}"
BLOCK="${PROD_REF_BLOCK:-sdsynzsflubdxnelgthh}"
case "$TARGET" in *"$BLOCK"*) echo "REFUSING: the target looks like the live project" >&2; exit 2;; esac
marked=$(psql "$TARGET" -qAtX -v ON_ERROR_STOP=1 -c "select count(*) from pg_namespace where nspname = 'dua_scratch'")
[ "$marked" = "1" ] || { echo "REFUSING: the target is not marked as a scratch project (no dua_scratch schema)" >&2; exit 2; }
psql "$TARGET" -qAtX -v ON_ERROR_STOP=1 <<'SQL' > /dev/null
drop schema if exists public cascade;
create schema public;
drop schema if exists supabase_migrations cascade;
do $$
declare t text;
begin
  for t in select format('%I.%I', schemaname, tablename) from pg_tables where schemaname = 'auth' and tablename <> 'schema_migrations' loop
    execute 'truncate table ' || t || ' cascade';
  end loop;
end $$;
SQL
echo "scratch project emptied"
