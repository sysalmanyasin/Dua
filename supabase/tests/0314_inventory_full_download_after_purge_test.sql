\set ON_ERROR_STOP on
-- 0314: a first full download is not refused after the daily purge. Invented data only.
-- The real failure (13 Dec 2026): 5,784 products, purge point inside the oldest rows, first copy stopped after page 1.
begin;
create function pg_temp.as_user(uid uuid, lvl text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', lvl, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000a1','a@t'), ('00000000-0000-0000-0000-0000000000b1','j@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1','owner','Test Owner');
insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-000000000001','J One');
insert into public.profiles(user_id, staff_id, username, role_template) values
  ('00000000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-000000000001','junior1','junior');

do $t$ declare
  r jsonb; j jsonb; since bigint; pages int; total int; ps bigint; ps2 bigint; s0 bigint;
begin
  -- 2,400 products in the file, 600 of them old ones that will be removed first (so they carry the lowest counters)
  set local role service_role;
  r := public.inventory_apply_sync(jsonb_build_object('products', (
         select jsonb_agg(jsonb_build_object('code', 'P' || lpad(i::text, 5, '0'), 'name', 'Item ' || i, 'qty', 1, 'price', 2, 'net_qty_30_days', 0)) from generate_series(1, 2400) i)),
       'dropbox', null, false, 'h1');
  perform pg_temp.ok((r->>'count')::int = 2400, 'setup: 2,400 products loaded');
  -- the next file no longer lists the first 600: they become tombstones
  r := public.inventory_apply_sync(jsonb_build_object('products', (
         select jsonb_agg(jsonb_build_object('code', 'P' || lpad(i::text, 5, '0'), 'name', 'Item ' || i, 'qty', 1, 'price', 2, 'net_qty_30_days', 0)) from generate_series(601, 2400) i)),
       'dropbox', null, true, 'h2');
  reset role;
  perform pg_temp.ok((select active_count from public.inventory_sync_state) = 1800, 'setup: 1,800 products are active, 600 are tombstones');
  -- they are older than 30 days; the daily clean-up deletes them and remembers the purge point
  select max(seq_stock) into ps from public.inventory_products where not active;
  update public.inventory_products set deactivated_at = now() - interval '31 days' where not active;
  set local role service_role;
  perform public.inventory_prune();
  reset role;
  perform pg_temp.ok((select purged_through_stock from public.inventory_sync_state) = ps and ps > 600, 'setup: the purge point is ' || ps);
  select seq_stock, purged_through_sales into s0, ps2 from public.inventory_sync_state;

  -- ── the OLD behaviour, still available to a caller that does not say "full": page 2 of a first copy is refused ──
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
  j := public.inventory_changes_stock(0, 500);
  perform pg_temp.ok((j->>'reset')::boolean is false and jsonb_array_length(j->'rows') = 500, 'page 1 of a first copy is served');
  since := (j->>'next')::bigint;
  perform pg_temp.ok(since > 0 and since < ps, 'the end of page 1 is below the purge point (the situation that broke the phone)');
  perform pg_temp.ok((public.inventory_changes_stock(since, 500)->>'reset')::boolean is true, 'without p_full, page 2 is still answered with reset (old behaviour kept)');

  -- ── the FIX: a first copy says p_full and gets every page ──
  since := 0; pages := 0; total := 0;
  loop
    j := public.inventory_changes_stock(since, 500, true);
    pages := pages + 1;
    perform pg_temp.ok((j->>'reset')::boolean is false, 'p_full: page ' || pages || ' is not refused');
    total := total + jsonb_array_length(j->'rows');
    exit when (j->>'done')::boolean or pages > 20;
    since := (j->>'next')::bigint;
  end loop;
  perform pg_temp.ok(total = 1800 and pages = 4, 'p_full: all 1,800 active products arrive in 4 pages (got ' || total || ' in ' || pages || ')');

  -- ── a copy that is genuinely behind the purge point is still told to start over when it asks incrementally ──
  perform pg_temp.ok((public.inventory_changes_stock(ps - 1)->>'reset')::boolean is true, 'an incremental caller below the purge point is still told to reset');
  perform pg_temp.ok((public.inventory_changes_stock(ps)->>'reset')::boolean is false, 'an incremental caller at the purge point is fine');
  -- p_full never lets a caller read beyond the server's counter or skip the permission check
  perform pg_temp.ok((public.inventory_changes_stock(s0 + 1000, 500, true)->>'reset')::boolean is true, 'p_full does not hide a counter that is ahead of the server');
  reset role;

  -- ── sales feed: same rule, and still owner-only ──
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
  j := public.inventory_changes_sales(0, 500);
  since := (j->>'next')::bigint;
  perform pg_temp.ok(since < ps2, 'sales: the end of page 1 is below the sales purge point');
  perform pg_temp.ok((public.inventory_changes_sales(since, 500)->>'reset')::boolean is true, 'sales: without p_full page 2 is refused (old behaviour)');
  since := 0; pages := 0; total := 0;
  loop
    j := public.inventory_changes_sales(since, 500, true);
    pages := pages + 1; total := total + jsonb_array_length(j->'rows');
    exit when (j->>'done')::boolean or pages > 20;
    since := (j->>'next')::bigint;
  end loop;
  perform pg_temp.ok(total = 1800, 'sales p_full: all 1,800 active products arrive');
  reset role;
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
  begin perform public.inventory_changes_sales(0, 500, true); perform pg_temp.ok(false, 'junior sales');
  exception when sqlstate '42501' then perform pg_temp.ok(true, 'a junior still cannot read the sales feed, even with p_full (pass: refused)'); end;
  reset role;
  set local role anon;
  begin perform public.inventory_changes_stock(0, 500, true); perform pg_temp.ok(false, 'anon');
  exception when insufficient_privilege then perform pg_temp.ok(true, 'anon cannot call the new signature (pass: refused)'); end;
  reset role;
end $t$;
rollback;
