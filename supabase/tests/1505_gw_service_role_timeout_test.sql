-- Tests for 1505: the Edge Functions' role has a 30 s limit, and the browser roles are not changed by it.
\set ON_ERROR_STOP on
begin;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;

select pg_temp.ok((select 'statement_timeout=30s' = any(rolconfig) from pg_roles where rolname = 'service_role'), 'service_role has a 30 s statement limit');
select pg_temp.ok(coalesce((select not exists (select 1 from unnest(rolconfig) c where c like 'statement_timeout=%') from pg_roles where rolname = 'anon'), true),
  'anon is not given a limit by this migration');
select pg_temp.ok(coalesce((select not exists (select 1 from unnest(rolconfig) c where c like 'statement_timeout=%') from pg_roles where rolname = 'authenticated'), true),
  'authenticated is not given a limit by this migration');
rollback;
