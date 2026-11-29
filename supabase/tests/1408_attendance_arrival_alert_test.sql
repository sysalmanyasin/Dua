-- Tests for 1408_attendance_arrival_alert: the owner is alerted when someone arrives (Android automatic, iPhone, or by hand), only for a
-- recorded arrival, only to the owner, and the alert can never block or fail the attendance record.
\set ON_ERROR_STOP on
begin;
create function pg_temp.as_user(uid uuid, lvl text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', lvl, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;
create function pg_temp.hash(s text) returns text language sql as $$ select encode(sha256(convert_to(s, 'UTF8')), 'hex') $$;
create function pg_temp.alerts() returns bigint language sql as $$ select count(*) from public.notifications where kind = 'attendance.checked_in' $$;

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000a1','a@t'),('00000000-0000-0000-0000-0000000000b1','j@t'),
  ('00000000-0000-0000-0000-0000000000c1','s@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1','owner','Test Owner');
insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-000000000001','Ayesha Khan'),('10000000-0000-0000-0000-000000000002','Bilal Raza');
insert into public.profiles(user_id, staff_id, username, role_template) values
  ('00000000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-000000000001','junior1','junior'),
  ('00000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-000000000002','senior1','senior');
insert into public.user_permissions(user_id, perm_key, effect) values
  ('00000000-0000-0000-0000-0000000000b1', 'attendance.check_in', 'grant'), ('00000000-0000-0000-0000-0000000000c1', 'attendance.check_in', 'grant');

do $t$ declare
  v jsonb; n int; r public.notifications; site uuid; adev uuid := '20000000-0000-0000-0000-0000000000d1'; sa text; tok text; ios uuid; ios_secret text;
  own uuid := '00000000-0000-0000-0000-0000000000a1'; ua uuid := '00000000-0000-0000-0000-0000000000b1';
  s_a uuid := '10000000-0000-0000-0000-000000000001'; s_i uuid := '10000000-0000-0000-0000-000000000002';
  odev uuid := '20000000-0000-0000-0000-0000000000e1'; row_id uuid; t0 timestamptz := now() - interval '5 hours';
begin
  perform pg_temp.as_user(own, 'aal2');
  site := (public.mgmt_attendance_site_save(null, 'Test Shop', 10, 20, 100, true, 'first place', gen_random_uuid()) ->> 'id')::uuid;
  perform public.mgmt_attendance_auto_set(true, 'switch on', gen_random_uuid());
  reset role;

  -- the trigger is not something a client can call
  perform pg_temp.ok(not has_function_privilege('anon', 'public.attendance_arrival_alert()', 'execute')
                     and not has_function_privilege('authenticated', 'public.attendance_arrival_alert()', 'execute'), 'no client can call the trigger function');

  -- the time is Pakistan clock time: 04:02 UTC is 09:02 in Pakistan
  insert into public.mgmt_attendance (staff_id, user_id, business_date, at, kind, status, source)
    values (s_a, ua, '2026-11-20', '2026-11-20 04:02:00+00', 'in', 'accepted', 'app') returning id into row_id;
  select * into r from public.notifications where kind = 'attendance.checked_in';
  perform pg_temp.ok(pg_temp.alerts() = 1, 'a recorded arrival raises one alert');
  perform pg_temp.ok(r.payload ->> 'name' = 'Ayesha Khan' and r.payload ->> 'time' = '09:02' and r.payload ->> 'date' = '2026-11-20', 'it carries the name, the Pakistan time and the date');
  perform pg_temp.ok(r.dedupe_key = 'attendance.checked_in:' || row_id::text, 'and is deduplicated by the attendance row');
  -- 23:30 UTC is 04:30 the next morning in Pakistan: the hour wraps correctly
  insert into public.mgmt_attendance (staff_id, user_id, business_date, at, kind, status, source)
    values (s_i, null, '2026-11-21', '2026-11-20 23:30:00+00', 'in', 'accepted', 'web');
  perform pg_temp.ok((select payload ->> 'time' from public.notifications where kind = 'attendance.checked_in' and payload ->> 'name' = 'Bilal Raza') = '04:30', 'the Pakistan time wraps past midnight UTC');

  -- what stays quiet
  delete from public.notifications;
  insert into public.mgmt_attendance (staff_id, user_id, business_date, at, kind, status, source)
    values (s_a, ua, '2026-11-20', '2026-11-20 13:00:00+00', 'out', 'accepted', 'app');
  insert into public.mgmt_attendance (staff_id, user_id, business_date, at, kind, status, reject_reason, source)
    values (s_a, ua, '2026-11-20', '2026-11-20 14:00:00+00', 'in', 'rejected', 'outside', 'app');
  perform pg_temp.ok(pg_temp.alerts() = 0, 'leaving and a refused arrival raise no arrival alert');

  -- it can never block or fail the record, whatever happens to the alert
  create or replace function public.notify_owner(p_kind text, p_payload jsonb default '{}'::jsonb) returns uuid
    language plpgsql as $f$ begin raise exception 'boom'; end $f$;
  insert into public.mgmt_attendance (staff_id, user_id, business_date, at, kind, status, source)
    values (s_a, ua, '2026-11-22', '2026-11-22 04:00:00+00', 'in', 'accepted', 'app');
  perform pg_temp.ok(exists (select 1 from public.mgmt_attendance where business_date = '2026-11-22' and kind = 'in'), 'a failing alert does not stop the attendance record');
  perform pg_temp.ok(pg_temp.alerts() = 0, 'and nothing is left half-written');
end $t$;
rollback;

-- The real paths, each in its own transaction so the stand-in above is gone.
begin;
create function pg_temp.as_user(uid uuid, lvl text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', lvl, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;
create function pg_temp.hash(s text) returns text language sql as $$ select encode(sha256(convert_to(s, 'UTF8')), 'hex') $$;

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000a1','a@t'),('00000000-0000-0000-0000-0000000000b1','j@t'),
  ('00000000-0000-0000-0000-0000000000c1','s@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1','owner','Test Owner');
insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-000000000001','Ayesha Khan'),('10000000-0000-0000-0000-000000000002','Bilal Raza');
insert into public.profiles(user_id, staff_id, username, role_template) values
  ('00000000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-000000000001','junior1','junior'),
  ('00000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-000000000002','senior1','senior');
insert into public.user_permissions(user_id, perm_key, effect) values
  ('00000000-0000-0000-0000-0000000000b1', 'attendance.check_in', 'grant'), ('00000000-0000-0000-0000-0000000000c1', 'attendance.check_in', 'grant');

do $t$ declare
  v jsonb; n int; site uuid; adev uuid := '20000000-0000-0000-0000-0000000000d1'; odev uuid := '20000000-0000-0000-0000-0000000000e1';
  sa text; tok text; ios uuid; ios_secret text; t0 timestamptz := now() - interval '5 hours';
  own uuid := '00000000-0000-0000-0000-0000000000a1'; ua uuid := '00000000-0000-0000-0000-0000000000b1'; ui uuid := '00000000-0000-0000-0000-0000000000c1';
  s_i uuid := '10000000-0000-0000-0000-000000000002';
begin
  perform pg_temp.as_user(own, 'aal2');
  perform public.mgmt_attendance_site_save(null, 'Test Shop', 10, 20, 100, true, 'first place', gen_random_uuid());
  perform public.mgmt_attendance_auto_set(true, 'switch on', gen_random_uuid());
  reset role;

  -- the owner's phone and a staff phone, both with a push address
  perform pg_temp.as_user(own);
  perform public.app_device_register(odev, repeat('o', 40), '1.0', false);
  reset role;
  perform pg_temp.as_user(ua);
  perform public.app_device_register(adev, repeat('a', 40), '1.0', false);
  sa := public.app_device_attendance_enroll(adev) ->> 'secret';
  reset role;

  -- automatic Android arrival
  v := public.app_attendance_event(adev, pg_temp.hash(sa), gen_random_uuid(), 'in', t0, 10.0005, 20, 12, false);
  perform pg_temp.ok(v ->> 'status' = 'accepted', 'an Android arrival is recorded');
  perform pg_temp.ok((select count(*) from public.notifications where kind = 'attendance.checked_in' and payload ->> 'name' = 'Ayesha Khan') = 1, 'and the owner is alerted by name');
  -- a repeat is ignored by the event function (no row), so there is no second alert
  perform public.app_attendance_event(adev, pg_temp.hash(sa), gen_random_uuid(), 'in', t0 + interval '5 minutes', 10.0005, 20, 12, false);
  perform pg_temp.ok((select count(*) from public.notifications where kind = 'attendance.checked_in') = 1, 'an ignored repeat raises no second alert');
  -- a refused event raises none
  perform public.app_attendance_event(adev, pg_temp.hash(sa), gen_random_uuid(), 'out', t0 + interval '10 minutes', 10.0005, 20, 12, true);
  perform pg_temp.ok((select count(*) from public.notifications where kind = 'attendance.checked_in') = 1, 'a refused event raises no arrival alert');

  -- iPhone arrival, another person
  perform pg_temp.as_user(own, 'aal2');
  tok := public.mgmt_attendance_ios_enrol_create(s_i, false, 'new iphone', gen_random_uuid()) ->> 'token';
  reset role;
  v := public.app_ios_enrol_consume(pg_temp.hash(tok), 'iPhone');
  ios := (v ->> 'device_id')::uuid; ios_secret := v ->> 'secret';
  v := public.app_attendance_event(ios, pg_temp.hash(ios_secret), gen_random_uuid(), 'in', t0 + interval '1 hour', 10.0005, 20, 12, false);
  perform pg_temp.ok(v ->> 'status' = 'accepted', 'an iPhone arrival is recorded');
  perform pg_temp.ok((select count(*) from public.notifications where kind = 'attendance.checked_in' and payload ->> 'name' = 'Bilal Raza') = 1, 'and the owner is alerted for the iPhone too');

  -- who receives it: the owner's phone only, never the staff phone (default rule: everyone with notifications.view)
  select count(*) into n from public.app_push_tokens_for('attendance.checked_in') where device_id = odev;
  perform pg_temp.ok(n = 1, 'the owner''s phone receives the arrival alert');
  select count(*) into n from public.app_push_tokens_for('attendance.checked_in') where device_id = adev;
  perform pg_temp.ok(n = 0, 'the staff phone does not');
end $t$;
rollback;
