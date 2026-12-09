-- Tests for 1503: the on-demand report queue (switch, permissions, parameter checks, idempotency, lease, expiry, caps).
\set ON_ERROR_STOP on
begin;
create function pg_temp.as_user(uid uuid, lvl text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', lvl, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;
create function pg_temp.fails(sql text, msg text, state text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if sqlstate <> state then raise exception 'FAIL (wrong error % "%"): %', sqlstate, sqlerrm, msg; end if;
    raise notice 'pass (refused): %', msg; return;
  end;
  raise exception 'FAIL (was allowed): %', msg;
end $$;

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000a1','a@t'),('00000000-0000-0000-0000-0000000000b1','j@t'),('00000000-0000-0000-0000-0000000000b2','j2@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1','owner','Test Owner');
insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-000000000001','J One'),('10000000-0000-0000-0000-000000000002','J Two');
insert into public.profiles(user_id, staff_id, username, role_template) values
 ('00000000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-000000000001','junior1','junior'),
 ('00000000-0000-0000-0000-0000000000b2','10000000-0000-0000-0000-000000000002','junior2','junior');
insert into public.user_permissions(user_id, perm_key, effect) values ('00000000-0000-0000-0000-0000000000b2','candela.view','grant');

do $t$ declare t text; begin
  perform pg_temp.ok((select not requests_enabled from public.gw_settings), 'the switch is off after the migration');
  perform pg_temp.ok((select count(*) from public.gw_report_types where enabled) = 0, 'no report is enabled after the migrations');
  foreach t in array array['gw_settings', 'gw_report_types', 'gw_requests'] loop
    perform pg_temp.ok(not has_table_privilege('authenticated', 'public.' || t, 'select, insert, update, delete'), t || ': signed-in users have no table access');
  end loop;
  foreach t in array array['gw_request_claim(uuid)', 'gw_request_submit(uuid,uuid,jsonb,timestamptz,text)', 'gw_requests_sweep()', 'gw_check_params(jsonb,integer,jsonb)'] loop
    perform pg_temp.ok(not has_function_privilege('authenticated', 'public.' || t, 'execute'), t || ': signed-in users cannot run it');
  end loop;
end $t$;

-- test-only report type (real ones arrive with their .sql files)
insert into public.gw_report_types (query_id, title, permission, params, max_days, row_cap, enabled) values
 ('test_sales', 'Test sales', 'candela.view',
  '{"from":{"type":"date","required":true},"to":{"type":"date","required":true},"q":{"type":"text","min":2,"max":20},"top":{"type":"int","min":1,"max":100}}', 31, 3, true);

do $t$ declare
  owner constant uuid := '00000000-0000-0000-0000-0000000000a1';
  junior constant uuid := '00000000-0000-0000-0000-0000000000b1';
  trusted constant uuid := '00000000-0000-0000-0000-0000000000b2';
  d date := (now() at time zone 'Asia/Karachi')::date;
  good jsonb; r jsonb; c jsonb; dev uuid; dev2 uuid; i int; bad jsonb;
  id1 uuid := gen_random_uuid(); id2 uuid := gen_random_uuid();
  make text := 'select public.gw_request_create(gen_random_uuid(), ''test_sales'', %L::jsonb)';
begin
  good := jsonb_build_object('from', d - 1, 'to', d);
  dev := public.gw_register_device('SERVER16', repeat('a', 64));
  dev2 := public.gw_register_device('OTHER', repeat('b', 64));

  perform pg_temp.as_user(trusted);
  perform pg_temp.fails(format(make, good), 'nothing can be requested while switched off', '55000');
  perform pg_temp.fails('select public.gw_requests_set_enabled(true)', 'candela.view alone cannot flip the switch', '42501');
  reset role;
  perform pg_temp.as_user(owner);
  perform pg_temp.fails('select public.gw_requests_set_enabled(true)', 'an admin without the second factor cannot flip the switch', '42501');
  reset role;
  perform pg_temp.as_user(owner, 'aal2');
  perform pg_temp.ok(public.gw_requests_set_enabled(true), 'the owner switches reports on');
  reset role;

  perform pg_temp.as_user(junior);
  perform pg_temp.fails(format(make, good), 'a user without the permission is refused', '42501');
  reset role;

  perform pg_temp.as_user(trusted);
  perform pg_temp.fails('select public.gw_request_create(gen_random_uuid(), ''select_1'', ''{}'')', 'an unknown query id is refused', '42501');
  foreach bad in array array[
    jsonb_build_object('from', d - 1),
    jsonb_build_object('from', d - 1, 'to', d, 'sql', 'SELECT 1'),
    jsonb_build_object('from', '2026-01-01''; DROP TABLE x;--', 'to', d),
    jsonb_build_object('from', '2026-02-30', 'to', d),
    jsonb_build_object('from', d, 'to', d - 1),
    jsonb_build_object('from', d - 31, 'to', d),
    jsonb_build_object('from', d, 'to', d + 1),
    good || '{"top": "5; DROP TABLE x"}', good || '{"top": 1.5}', good || '{"top": 101}',
    good || '{"q": "a"}', good || jsonb_build_object('q', repeat('x', 21)), good || jsonb_build_object('q', E'ab\ncd'),
    good || '{"q": {"a": 1}}', good || '{"q": null}', '[]'::jsonb] loop
    perform pg_temp.fails(format(make, bad), 'bad parameters are refused: ' || bad::text, '22023');
  end loop;

  r := public.gw_request_create(id1, 'test_sales', good || '{"q": "O''Brien; --"}');
  perform pg_temp.ok(r ->> 'status' = 'queued', 'hostile-looking text is accepted only as a plain value (the gateway binds it)');
  r := public.gw_request_create(id1, 'test_sales', good || '{"q": "O''Brien; --"}');
  reset role;
  perform pg_temp.ok((select count(*) from public.gw_requests) = 1, 'sending the same request twice stores it once');
  perform pg_temp.as_user(trusted);
  perform pg_temp.fails(format('select public.gw_request_create(%L, ''test_sales'', %L::jsonb)', id1, good), 'an id cannot be reused for a different request', '23505');
  perform public.gw_request_create(id2, 'test_sales', good);
  perform public.gw_request_create(gen_random_uuid(), 'test_sales', good);
  perform pg_temp.fails(format(make, good), 'a fourth waiting request is refused', '53400');
  reset role;

  perform pg_temp.as_user(owner, 'aal2');
  perform pg_temp.fails(format('select public.gw_request_get(%L)', id1), 'another person cannot read the request', '42501');
  reset role;

  -- claim and submit
  update public.gw_requests set created_at = now() - interval '10 seconds' where id = id1;
  c := public.gw_request_claim(dev);
  perform pg_temp.ok(c ->> 'id' = id1::text and (c ->> 'row_cap')::int = 3, 'the oldest request is claimed with its row cap');
  perform pg_temp.ok(public.gw_request_claim(dev) is null, 'one report at a time: nothing else is handed out while one runs');
  perform pg_temp.ok(public.gw_request_claim(dev2) is null, 'a second device cannot claim meanwhile either');
  perform pg_temp.ok(not public.gw_request_submit(dev2, id1, '[]', now(), null), 'another device cannot submit the result');
  perform pg_temp.ok(public.gw_request_submit(dev, id1, '[{"a":1},{"a":2}]', now(), null), 'the claiming device submits');
  perform pg_temp.ok(not public.gw_request_submit(dev, id1, '[]', now(), null), 'a result is accepted once only');
  perform pg_temp.as_user(trusted);
  r := public.gw_request_get(id1);
  reset role;
  perform pg_temp.ok(r ->> 'status' = 'done' and (r ->> 'row_count')::int = 2 and r ->> 'extracted_at' is not null, 'the requester reads the result with its time');

  -- over the cap
  c := public.gw_request_claim(dev);
  perform pg_temp.ok(public.gw_request_submit(dev, (c ->> 'id')::uuid, '[1,2,3,4]', now(), null), 'an oversized result is taken in');
  perform pg_temp.ok((select status = 'failed' and result is null from public.gw_requests where id = (c ->> 'id')::uuid), '... as a failure that stores no rows');

  -- lease lost: failed, never run again
  c := public.gw_request_claim(dev);
  update public.gw_requests set lease_until = now() - interval '1 second' where id = (c ->> 'id')::uuid;
  perform pg_temp.ok(not public.gw_request_submit(dev, (c ->> 'id')::uuid, '[]', now(), null), 'a late result is refused');
  perform pg_temp.ok(public.gw_request_claim(dev) is null, 'a request whose lease ran out is not handed out again');
  perform pg_temp.ok((select status from public.gw_requests where id = (c ->> 'id')::uuid) = 'failed', '... it is marked failed');

  -- expiry while the gateway is away
  id2 := gen_random_uuid();
  perform pg_temp.as_user(trusted);
  perform public.gw_request_create(id2, 'test_sales', good);
  reset role;
  update public.gw_requests set expires_at = now() - interval '1 second' where id = id2;
  perform pg_temp.as_user(trusted);
  perform pg_temp.ok(public.gw_request_get(id2) ->> 'status' = 'expired', 'a request that waited too long reads as expired');
  reset role;
  perform pg_temp.ok(public.gw_request_claim(dev) is null, 'an expired request is never run');

  -- revoked device, switch off, permission removed
  perform pg_temp.as_user(trusted);
  perform public.gw_request_create(gen_random_uuid(), 'test_sales', good);
  reset role;
  perform public.gw_revoke_device(dev2);
  perform pg_temp.ok(public.gw_request_claim(dev2) is null, 'a revoked device gets nothing');
  perform pg_temp.as_user(owner, 'aal2');
  perform public.gw_requests_set_enabled(false);
  reset role;
  perform pg_temp.ok(public.gw_request_claim(dev) is null, 'switched off: nothing is handed out');
  update public.user_permissions set effect = 'deny' where user_id = trusted and perm_key = 'candela.view';
  perform pg_temp.as_user(trusted);
  perform pg_temp.fails(format('select public.gw_request_get(%L)', id1), 'after the permission is removed the old result cannot be read', '42501');
  reset role;

  update public.user_permissions set effect = 'grant' where user_id = trusted and perm_key = 'candela.view';
  update public.gw_requests set created_at = now() - interval '25 hours';
  perform pg_temp.as_user(trusted);
  perform pg_temp.ok(public.gw_request_get(id1) ->> 'result' is null, 'a result older than a day is not returned even before housekeeping');
  reset role;
  perform public.gw_requests_sweep();
  perform pg_temp.ok((select count(*) from public.gw_requests where result is not null) = 0, 'results are removed after a day');
  perform pg_temp.as_user(trusted);
  r := public.gw_request_create(id1, 'test_sales', good || '{"q": "O''Brien; --"}');
  reset role;
  perform pg_temp.ok(r ->> 'status' = 'done', 'the same request sent a day later is not queued again');
  update public.gw_requests set created_at = now() - interval '31 days';
  perform public.gw_requests_sweep();
  perform pg_temp.ok((select count(*) from public.gw_requests) = 0, 'rows are deleted after 30 days');
  perform pg_temp.fails(format('select public.gw_check_params(%L, 31, %L)', '{"from":{"type":"date"},"to":{"type":"date"}}'::jsonb, jsonb_build_object('from', d)),
    'a report with a day limit needs both dates', '22023');
end $t$;
rollback;
