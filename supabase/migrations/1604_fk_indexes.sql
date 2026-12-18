-- 1604_fk_indexes: an index for every foreign key in `public` that has none (KI-21; the Supabase performance advisor listed 158 on 18 Dec 2026).
-- Why: deleting or updating a parent row, and joins from child to parent, scan the whole child table when the foreign-key columns have no index.
-- The tables are small today, so this is housekeeping that keeps those operations cheap as data grows. It changes no data, no policy and no function.
-- A foreign key counts as covered when some index on the same table starts with exactly its columns, in order (the advisor's own rule).
-- Safe to re-run: covered keys are skipped, and the index name is deterministic (`<table>_<columns>_fk_idx`, shortened with a hash past 63 characters).
do $do$
declare
  r record;
  idx_name text;
  n integer := 0;
begin
  for r in
    select c.oid as con_oid, t.relname as tbl, c.conkey,
           (select array_agg(a.attname::text order by k.ord)
              from unnest(c.conkey) with ordinality as k(attnum, ord)
              join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum) as cols,
           c.conrelid
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid
      join pg_namespace s on s.oid = t.relnamespace
     where c.contype = 'f'
       and s.nspname = 'public'
       and t.relkind in ('r', 'p')
       and not exists (
         select 1 from pg_index i
          where i.indrelid = c.conrelid
            and i.indisvalid
            and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] = c.conkey::int2[]
       )
     order by t.relname, c.conname
  loop
    idx_name := format('%s_%s_fk_idx', r.tbl, array_to_string(r.cols, '_'));
    if length(idx_name) > 63 then
      idx_name := left(idx_name, 54) || '_' || substr(md5(idx_name), 1, 8);
    end if;
    execute format('create index if not exists %I on public.%I (%s)', idx_name, r.tbl,
                   (select string_agg(format('%I', col), ', ') from unnest(r.cols) as col));
    n := n + 1;
  end loop;
  raise notice '1604_fk_indexes: % foreign-key index(es) created', n;
end
$do$;
