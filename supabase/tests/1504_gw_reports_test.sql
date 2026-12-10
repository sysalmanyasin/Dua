-- Tests for 1504: the registered reports, what each person sees, the owner view and the per-report switch.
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

do $t$ declare
  owner constant uuid := '00000000-0000-0000-0000-0000000000a1';
  junior constant uuid := '00000000-0000-0000-0000-0000000000b1';
  trusted constant uuid := '00000000-0000-0000-0000-0000000000b2';
  r jsonb;
begin
  perform pg_temp.ok((select count(*) from public.gw_report_types where not enabled) = 8, 'eight types are registered (three from 1504, four from 1506, the stock update from 1507), all switched off');
  perform public.gw_register_device('SERVER16', repeat('a', 64));
  perform pg_temp.as_user(trusted);
  perform pg_temp.ok(jsonb_array_length(public.gw_reports_list() -> 'reports') = 0, 'a switched-off report is not offered');
  perform pg_temp.fails('select public.gw_overview()', 'candela.view alone cannot open the owner view', '42501');
  perform pg_temp.fails('select public.gw_report_set_enabled(''sales_range'', true)', 'candela.view alone cannot switch a report', '42501');
  reset role;
  perform pg_temp.as_user(owner, 'aal2');
  perform pg_temp.ok(public.gw_report_set_enabled('sales_range', true), 'the owner switches one report on');
  perform pg_temp.fails('select public.gw_report_set_enabled(''nope'', true)', 'an unknown report is refused', '22023');
  r := public.gw_overview();
  perform pg_temp.ok(jsonb_array_length(r -> 'reports') = 8 and r -> 'devices' -> 0 ->> 'name' = 'SERVER16', 'the owner view lists reports and the device');
  perform pg_temp.ok(r::text !~ repeat('a', 64), 'the owner view never carries the token hash');
  reset role;
  perform pg_temp.as_user(trusted);
  r := public.gw_reports_list();
  perform pg_temp.ok(jsonb_array_length(r -> 'reports') = 1 and r -> 'reports' -> 0 ->> 'query_id' = 'sales_range', 'a permitted user is offered it');
  reset role;
  update public.gw_devices set last_seen_at = now();
  perform pg_temp.as_user(junior);
  r := public.gw_reports_list();
  perform pg_temp.ok(jsonb_array_length(r -> 'reports') = 0 and r ->> 'last_seen_at' is null, 'a user without the permission learns nothing');
  reset role;
end $t$;
rollback;
