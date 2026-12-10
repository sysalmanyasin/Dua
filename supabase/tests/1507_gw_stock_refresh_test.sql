-- Tests for 1507: the live "Sync now" request type (arrives off, needs inventory.sync, one every 5 minutes, one-row answer).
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
insert into public.user_permissions(user_id, perm_key, effect) values ('00000000-0000-0000-0000-0000000000b2','inventory.sync','grant');

do $t$ declare
  owner constant uuid := '00000000-0000-0000-0000-0000000000a1';
  junior constant uuid := '00000000-0000-0000-0000-0000000000b1';
  syncer constant uuid := '00000000-0000-0000-0000-0000000000b2';
  dev uuid; c jsonb; id1 uuid := gen_random_uuid(); id2 uuid := gen_random_uuid();
  make text := 'select public.gw_request_create(%L::uuid, ''stock_refresh'', ''{}''::jsonb)';
begin
  dev := public.gw_register_device('SERVER16', repeat('a', 64));
  perform pg_temp.ok((select not enabled and permission = 'inventory.sync' and row_cap = 1 and params = '{}'::jsonb from public.gw_report_types where query_id = 'stock_refresh'),
    'the stock update type arrives switched off, needs inventory.sync and takes no parameters');
  perform pg_temp.ok(has_function_privilege('authenticated', 'public.gw_request_create(uuid,text,jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.gw_request_create(uuid,text,jsonb)', 'execute'), 'the replaced function keeps its grants');

  perform pg_temp.as_user(owner, 'aal2');
  perform public.gw_requests_set_enabled(true);
  perform pg_temp.fails(format(make, id1), 'refused while the type itself is switched off', '42501');
  perform public.gw_report_set_enabled('stock_refresh', true);
  reset role;

  perform pg_temp.as_user(junior);
  perform pg_temp.fails(format(make, gen_random_uuid()), 'a user without inventory.sync is refused', '42501');
  reset role;

  perform pg_temp.as_user(syncer);
  perform pg_temp.fails('select public.gw_request_create(gen_random_uuid(), ''stock_refresh'', ''{"from":"2026-01-01"}''::jsonb)', 'parameters are not accepted', '22023');
  perform pg_temp.ok((public.gw_request_create(id1, 'stock_refresh', '{}') ->> 'status') = 'queued', 'a person with inventory.sync can ask for a stock update');
  perform pg_temp.ok((public.gw_request_create(id1, 'stock_refresh', '{}') ->> 'status') = 'queued', 'sending the same request again is not a second request');
  perform pg_temp.fails(format(make, id2), 'a second update within 5 minutes is refused', '53400');
  reset role;
  perform pg_temp.as_user(owner, 'aal2');
  perform pg_temp.fails(format(make, gen_random_uuid()), 'the 5 minutes are for the whole shop, not per person', '53400');
  reset role;

  c := public.gw_request_claim(dev);
  perform pg_temp.ok((c ->> 'query_id') = 'stock_refresh' and (c ->> 'row_cap')::int = 1 and c -> 'params' = '{}'::jsonb, 'the poller is handed the stock update with no parameters');
  perform pg_temp.ok(public.gw_request_submit(dev, id1, '[{"updated":true}]', now(), null), 'the poller answers with one row');

  perform pg_temp.as_user(syncer);
  perform pg_temp.ok((public.gw_request_get(id1) ->> 'status') = 'done', 'the person sees it done');
  perform pg_temp.fails(format(make, gen_random_uuid()), 'a finished update still counts for 5 minutes', '53400');
  reset role;

  update public.gw_requests set created_at = now() - interval '6 minutes' where id = id1;
  perform pg_temp.as_user(syncer);
  perform pg_temp.ok((public.gw_request_create(id2, 'stock_refresh', '{}') ->> 'status') = 'queued', 'after 5 minutes another update is allowed');
  reset role;

  c := public.gw_request_claim(dev);
  perform pg_temp.ok(public.gw_request_submit(dev, id2, null, null, 'The shop computer could not read this report.'), 'a failed update is reported as failed');
  update public.gw_requests set created_at = now() - interval '1 minute' where id = id2;
  perform pg_temp.as_user(syncer);
  perform pg_temp.ok((public.gw_request_create(gen_random_uuid(), 'stock_refresh', '{}') ->> 'status') = 'queued', 'a failed update does not block a try again');
  reset role;
end $t$;
rollback;
