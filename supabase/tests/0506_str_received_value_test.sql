-- Tests for 0506_str_received_value (internal, STR-owned). All figures and codes are invented.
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
insert into public.user_permissions(user_id, perm_key, effect) values ('00000000-0000-0000-0000-0000000000b1','str.view','grant');

do $t$ declare r jsonb; begin
  -- nothing yet
  r := public.str_received_value(date '2031-03-10');
  perform pg_temp.ok((r->>'value')::numeric = 0 and (r->>'str_count')::int = 0 and (r->>'line_count')::int = 0, 'a day with no STRs gives 0, 0, 0');
  perform pg_temp.ok((public.str_received_value(null)->>'value')::numeric = 0, 'a null date gives 0');

  insert into public.str_headers (str_id, str_number, dispatch_status, receive_status, str_status, str_date, receive_date, direction) values
    (1, 'IN-OK-A',   'Dispatched', 'Received', 'Open', date '2031-03-08', date '2031-03-10', 'in'),
    (2, 'IN-OK-B',   'Dispatched', 'Received', 'Open', date '2031-03-08', date '2031-03-10', 'in'),
    (3, 'OUT-RECV',  'Dispatched', 'Received', 'Open', date '2031-03-08', date '2031-03-10', 'out'),
    (4, 'IN-NOTRCV', 'Dispatched', '',          'Open', date '2031-03-08', date '2031-03-10', 'in'),
    (5, 'IN-OTHERDAY','Dispatched','Received', 'Open', date '2031-03-08', date '2031-03-09', 'in'),
    (6, 'IN-NULLS',  'Dispatched', 'Received', 'Open', date '2031-03-08', date '2031-03-10', 'in');
  insert into public.str_line_items (str_id, str_item_id, product_code, product_name, receive_qty, product_price) values
    (1, 1, 'P1', 'Syrup',  10, 25.50),
    (1, 2, 'P2', 'Tablet',  4, 100),
    (2, 1, 'P3', 'Drops',   2, 12.25),
    (3, 1, 'P4', 'Out',    50, 999),
    (4, 1, 'P5', 'Waiting', 5, 999),
    (5, 1, 'P6', 'Other day', 5, 999),
    (6, 1, 'P7', 'No qty',  null, 40),
    (6, 2, 'P8', 'Zero price', 3, 0);
  -- archive: one archived-only STR counts; one archived copy of live STR 1 must NOT be added again
  insert into public.str_archive_headers (str_id, str_number, str_date, receive_date, receive_status, direction, synced_at) values
    (50, 'ARC-ONLY', date '2031-03-08', date '2031-03-10', 'Received', 'in', now()),
    (1,  'IN-OK-A',  date '2031-03-08', date '2031-03-10', 'Received', 'in', now()),
    (51, 'ARC-OUT',  date '2031-03-08', date '2031-03-10', 'Received', 'out', now());
  insert into public.str_archive_lines (str_id, str_item_id, product_code, product_name, receive_qty, product_price) values
    (50, 1, 'P9', 'Archived', 6, 10),
    (1,  1, 'P1', 'Syrup',   10, 25.50),
    (51, 1, 'PA', 'Archived out', 7, 999);

  r := public.str_received_value(date '2031-03-10');
  -- STR 1: 10 x 25.50 + 4 x 100 = 655 ; STR 2: 2 x 12.25 = 24.50 ; STR 6: 0 + 0 ; archived-only: 6 x 10 = 60
  perform pg_temp.ok((r->>'value')::numeric = 739.5, 'value = incoming, Received, that day: live plus archived-only STRs (655 + 24.50 + 60)');
  perform pg_temp.ok((r->>'str_count')::int = 4, 'four STRs counted (1, 2, 6 and the archived-only one)');
  perform pg_temp.ok((r->>'line_count')::int = 6, 'six lines counted; the archived copy of a live STR is not added again');
  perform pg_temp.ok((public.str_received_value(date '2031-03-09')->>'value')::numeric = 4995, 'another day uses that day''s own receive date (5 x 999)');
  perform pg_temp.ok((public.str_received_value(date '2031-03-11')->>'value')::numeric = 0, 'a day nothing was received gives 0');

  -- nobody can call it from the browser, not even the owner with the second factor
  perform pg_temp.ok(not has_function_privilege('authenticated', 'public.str_received_value(date)', 'execute'), 'authenticated has no execute grant');
  perform pg_temp.ok(not has_function_privilege('anon', 'public.str_received_value(date)', 'execute'), 'anon has no execute grant');
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
  perform pg_temp.fails($q$select public.str_received_value(date '2031-03-10')$q$, 'a str.view holder cannot call it directly', '42501');
  reset role;
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
  perform pg_temp.fails($q$select public.str_received_value(date '2031-03-10')$q$, 'the owner cannot call it directly either', '42501');
  reset role;
  set local role anon;
  perform pg_temp.fails($q$select public.str_received_value(date '2031-03-10')$q$, 'anon cannot call it', '42501');
  reset role;
end $t$;
rollback;
