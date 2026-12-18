-- Tests for 1604_fk_indexes: every foreign key in `public` is covered by an index that starts with its columns.
\set ON_ERROR_STOP on
begin;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;
select pg_temp.ok(
  (select count(*) = 0
     from pg_constraint c
     join pg_class t on t.oid = c.conrelid
     join pg_namespace s on s.oid = t.relnamespace
    where c.contype = 'f' and s.nspname = 'public' and t.relkind in ('r', 'p')
      and not exists (select 1 from pg_index i
                       where i.indrelid = c.conrelid and i.indisvalid
                         and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] = c.conkey::int2[])),
  'no foreign key in public is left without a covering index');
select pg_temp.ok((select count(*) > 100 from pg_indexes where schemaname = 'public' and indexname like '%\_fk\_idx'), 'the migration created its indexes');
-- Re-running the migration creates nothing more (it is idempotent).
create temp table fk_before as select count(*) as n from pg_indexes where schemaname = 'public';
\i ../migrations/1604_fk_indexes.sql
select pg_temp.ok((select count(*) from pg_indexes where schemaname = 'public') = (select n from fk_before), 're-running the migration adds no index');
rollback;
