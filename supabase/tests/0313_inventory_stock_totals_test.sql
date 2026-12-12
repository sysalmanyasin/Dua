-- Tests for 0313_inventory_stock_totals (internal, Inventory-owned). All codes and figures are invented.
\set ON_ERROR_STOP on
begin;
create function pg_temp.as_user(uid uuid, lvl text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', lvl, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;
create function pg_temp.fails(sql text, msg text, part text default null) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if part is not null and sqlerrm not like '%' || part || '%' and sqlstate <> part then raise exception 'FAIL (wrong error "%"): %', sqlerrm, msg; end if;
    raise notice 'pass (refused): %', msg; return;
  end;
  raise exception 'FAIL (was allowed): %', msg;
end $$;

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000a1','a@t'),('00000000-0000-0000-0000-0000000000b1','v@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1','owner','Test Owner');
insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-000000000001','Viewer');
insert into public.profiles(user_id, staff_id, username, role_template) values
  ('00000000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-000000000001','viewer','junior');
insert into public.user_permissions(user_id, perm_key, effect) values ('00000000-0000-0000-0000-0000000000b1','inventory.view','grant');

do $t$ declare r jsonb; c jsonb; begin
  -- empty stock and no sync yet
  r := public.inventory_stock_totals();
  perform pg_temp.ok((r->>'stockValue')::numeric = 0 and (r->>'negativeValue')::numeric = 0 and (r->>'negativeCount')::int = 0, 'no products gives 0, 0, 0');
  perform pg_temp.ok(r->'syncedAt' = 'null'::jsonb, 'no successful sync gives a null syncedAt');

  insert into public.inventory_products (code, name, qty, price, active) values
    ('T-POS-1', 'Syrup',        10,    25.50, true),   -- 255
    ('T-POS-2', 'Tablet',        3,   100.333, true),  -- 300.999
    ('T-ZERO',  'Zero stock',    0,   500,    true),   -- counts nowhere
    ('T-NEG-1', 'Negative one', -4,    12.50, true),   -- -50
    ('T-NEG-2', 'Negative two', -1.5,  40,    true),   -- -60
    ('T-OFF-P', 'Removed positive', 100, 999, false),  -- inactive: ignored
    ('T-OFF-N', 'Removed negative', -100, 999, false); -- inactive: ignored
  r := public.inventory_stock_totals();
  perform pg_temp.ok((r->>'stockValue')::numeric = 556.00, 'stock value = qty x price over active products above zero (255 + 300.999, rounded to 556.00)');
  perform pg_temp.ok((r->>'negativeValue')::numeric = -110.00, 'negative value = qty x price over active products below zero (-50 + -60)');
  perform pg_temp.ok((r->>'negativeCount')::int = 2, 'two active products are below zero');

  -- last good sync: failed rows and older rows do not count
  insert into public.inventory_sync_log (synced_at, status, item_count) values
    (timestamptz '2031-03-10 04:00+00', 'ok', 7),
    (timestamptz '2031-03-10 06:00+00', 'ok', 7),
    (timestamptz '2031-03-10 08:00+00', 'failed', 0);
  r := public.inventory_stock_totals();
  perform pg_temp.ok((r->>'syncedAt')::timestamptz = timestamptz '2031-03-10 06:00+00', 'syncedAt is the latest successful sync (a later failed one is ignored)');

  -- parity with Home's numbers on the same data
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
  c := public.inventory_cover_summary();
  reset role;
  perform pg_temp.ok((c->>'stockValue')::numeric = (r->>'stockValue')::numeric, 'stock value equals inventory_cover_summary stockValue');
  perform pg_temp.ok((c->'negative'->>'value')::numeric = (r->>'negativeValue')::numeric, 'negative value equals inventory_cover_summary negative.value');
  perform pg_temp.ok((c->'negative'->>'count')::int = (r->>'negativeCount')::int, 'negative count equals inventory_cover_summary negative.count');

  -- nobody can call it from the browser
  perform pg_temp.ok(not has_function_privilege('authenticated', 'public.inventory_stock_totals()', 'execute'), 'authenticated has no execute grant');
  perform pg_temp.ok(not has_function_privilege('anon', 'public.inventory_stock_totals()', 'execute'), 'anon has no execute grant');
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
  perform pg_temp.fails($q$select public.inventory_stock_totals()$q$, 'an inventory.view holder cannot call it directly', '42501');
  reset role;
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
  perform pg_temp.fails($q$select public.inventory_stock_totals()$q$, 'the owner cannot call it directly either', '42501');
  reset role;
  set local role anon;
  perform pg_temp.fails($q$select public.inventory_stock_totals()$q$, 'anon cannot call it', '42501');
  reset role;
end $t$;
rollback;
