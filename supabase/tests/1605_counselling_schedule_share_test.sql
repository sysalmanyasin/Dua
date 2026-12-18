-- Tests for 1605: logging that a company was sent its monthly schedule.
\set ON_ERROR_STOP on
begin;
create function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', 'aal1', 'role', 'authenticated')::text, true);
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

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000016b1','m@t'),('00000000-0000-0000-0000-0000000016b2','v@t');
insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-0000000016b1','S Manager'),('10000000-0000-0000-0000-0000000016b2','S Viewer');
insert into public.profiles(user_id, staff_id, username, role_template) values
 ('00000000-0000-0000-0000-0000000016b1','10000000-0000-0000-0000-0000000016b1','cs.manager','junior'),
 ('00000000-0000-0000-0000-0000000016b2','10000000-0000-0000-0000-0000000016b2','cs.viewer','junior');
insert into public.user_permissions(user_id, perm_key, effect) values
 ('00000000-0000-0000-0000-0000000016b1','counter_counselling.manage','grant'),
 ('00000000-0000-0000-0000-0000000016b2','counter_counselling.view','grant');

do $t$ declare
  m constant uuid := '00000000-0000-0000-0000-0000000016b1'; v constant uuid := '00000000-0000-0000-0000-0000000016b2';
  mo date := date_trunc('month', public.counselling_today() + 40)::date; co uuid; co2 uuid; ap uuid; k uuid; d jsonb;
begin
  perform pg_temp.as_user(v);
  perform pg_temp.fails(format($q$select public.counselling_schedule_mark_shared(%L, %L, gen_random_uuid())$q$, gen_random_uuid(), mo), 'view-only user cannot log a shared schedule', '42501');
  reset role;

  perform pg_temp.as_user(m);
  co := public.counselling_company_save('{"name":"Share Co","representative_name":"Rep","whatsapp_number":"923001234567"}', gen_random_uuid());
  co2 := public.counselling_company_save('{"name":"Empty Co","representative_name":"Rep","whatsapp_number":"923001234568"}', gen_random_uuid());
  perform pg_temp.fails(format($q$select public.counselling_schedule_mark_shared(%L, %L, gen_random_uuid())$q$, co, mo), 'nothing scheduled: refused', '22023');
  ap := public.counselling_appointment_create(co, mo + 9, 'evening', gen_random_uuid());
  perform pg_temp.fails(format($q$select public.counselling_schedule_mark_shared(%L, %L, gen_random_uuid())$q$, co2, mo), 'a company with no visits that month is refused', '22023');
  perform pg_temp.fails(format($q$select public.counselling_schedule_mark_shared(%L, %L, gen_random_uuid())$q$, co, mo + 3), 'a month that is not the first day is refused', '22023');
  perform pg_temp.fails(format($q$select public.counselling_schedule_mark_shared(%L, %L, gen_random_uuid())$q$, gen_random_uuid(), mo), 'unknown company is refused', 'P0002');

  k := gen_random_uuid();
  perform pg_temp.ok(public.counselling_schedule_mark_shared(co, mo, k) is true, 'the share is logged');
  perform pg_temp.ok(public.counselling_schedule_mark_shared(co, mo, k) is true, 'the same key is answered again');
  perform pg_temp.ok((select count(*) from public.counselling_history where event_type = 'schedule_shared' and company_id = co) = 1, 'the same key logged one row');
  select detail into d from public.counselling_history where event_type = 'schedule_shared' and company_id = co;
  perform pg_temp.ok(d->'visits'->0->>'date' = (mo + 9)::text and d->'visits'->0->>'shift' = 'evening', 'logged visits come from the appointments');
  perform pg_temp.ok(d->>'month' = mo::text, 'month is logged');
  reset role;
end $t$;
rollback;
