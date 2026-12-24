-- Tests for 0643: ebill_report writes to the activity log, so it must not run in the API's read-only transaction.
\set ON_ERROR_STOP on
begin;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;

-- The API picks a read-only transaction for STABLE and IMMUTABLE functions, which a plain psql call never does.
select pg_temp.ok((select provolatile = 'v' from pg_proc where oid = 'public.ebill_report(date,date,text,text,text,int)'::regprocedure),
  'ebill_report is volatile, so the API gives it a transaction that can write the log');
select pg_temp.ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.provolatile <> 'v' and p.prosrc ~* '\mlog_activity\s*\('),
  'no STABLE or IMMUTABLE function writes to the activity log');
rollback;
