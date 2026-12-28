-- Tests for 1607: marking today's visit as missed.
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

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000016c1','mm@t'), ('00000000-0000-0000-0000-0000000016c2','mv@t');
insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-0000000016c1','M Manager'), ('10000000-0000-0000-0000-0000000016c2','M Viewer');
insert into public.profiles(user_id, staff_id, username, role_template) values
  ('00000000-0000-0000-0000-0000000016c1','10000000-0000-0000-0000-0000000016c1','mm.manager','junior'),
  ('00000000-0000-0000-0000-0000000016c2','10000000-0000-0000-0000-0000000016c2','mm.viewer','junior');
insert into public.user_permissions(user_id, perm_key, effect) values
  ('00000000-0000-0000-0000-0000000016c1','counter_counselling.manage','grant'),
  ('00000000-0000-0000-0000-0000000016c2','counter_counselling.view','grant');

do $t$ declare
  m constant uuid := '00000000-0000-0000-0000-0000000016c1';
  v constant uuid := '00000000-0000-0000-0000-0000000016c2';
  d date := public.counselling_today(); co uuid; td uuid; later uuid; n int; tz text := 'Asia/Karachi';
begin
  perform pg_temp.as_user(m);
  co := public.counselling_company_save('{"name":"Missed Co","representative_name":"R","whatsapp_number":"923001110003"}', gen_random_uuid());
  td := public.counselling_appointment_create(co, d, 'evening', gen_random_uuid());
  later := public.counselling_appointment_create(co, d + 1, 'evening', gen_random_uuid());
  perform pg_temp.fails(format($q$select public.counselling_checkin_mark_missed(%L, gen_random_uuid())$q$, later), 'a future visit cannot be marked missed', '22023');
  reset role;
  perform pg_temp.as_user(v);
  perform pg_temp.fails(format($q$select public.counselling_checkin_mark_missed(%L, gen_random_uuid())$q$, td), 'a view-only user is refused', '42501');
  reset role;
  perform pg_temp.as_user(m);
  perform pg_temp.ok(public.counselling_checkin_mark_missed(td, gen_random_uuid()), 'today''s visit can be marked missed');
  perform pg_temp.ok(not public.counselling_checkin_mark_missed(td, gen_random_uuid()), 'a second press changes nothing');
  reset role;
  perform pg_temp.ok((select status from public.counselling_checkins where appointment_id = td) = 'missed'
    and (select status from public.counselling_appointments where id = td) = 'upcoming', 'the check-in is missed, the visit stays upcoming');
  select count(*) into n from public.counselling_history where appointment_id = td and event_type = 'checkin_missed';
  perform pg_temp.ok(n = 1, 'one history row');
  perform public.counselling_reminder_prepare_at((d::timestamp + interval '19 hours') at time zone tz);
  select count(*) into n from public.counselling_history where appointment_id = td and event_type = 'reminder_prepared';
  perform pg_temp.ok(n = 0, 'no reminder or staff alert for a missed visit');
  perform pg_temp.as_user(m);
  perform public.counselling_checkin_record(td, gen_random_uuid());
  perform pg_temp.ok((select status from public.counselling_checkins where appointment_id = td) = 'checked_in', 'a mistake is undone by checking in');
  perform pg_temp.fails(format($q$select public.counselling_checkin_mark_missed(%L, gen_random_uuid())$q$, td), 'a checked-in visit cannot be marked missed', '22023');
  reset role;
end $t$;
rollback;
