-- Tests for 1407_app_device_unregister_keeps_history: signing out of the Android app, with and without tracking history.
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

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000a1','a@t'),('00000000-0000-0000-0000-0000000000b1','j@t'),
  ('00000000-0000-0000-0000-0000000000c1','s@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1','owner','Test Owner');
insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-000000000001','Junior One'),('10000000-0000-0000-0000-000000000002','Senior Two');
insert into public.profiles(user_id, staff_id, username, role_template) values
  ('00000000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-000000000001','junior1','junior'),
  ('00000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-000000000002','senior1','senior');
insert into public.user_permissions(user_id, perm_key, effect) values
  ('00000000-0000-0000-0000-0000000000b1', 'attendance.check_in', 'grant'), ('00000000-0000-0000-0000-0000000000c1', 'attendance.check_in', 'grant');

do $t$ declare
  v jsonb; sa text; sc text;
  own uuid := '00000000-0000-0000-0000-0000000000a1'; ua uuid := '00000000-0000-0000-0000-0000000000b1'; uc uuid := '00000000-0000-0000-0000-0000000000c1';
  da uuid := '20000000-0000-0000-0000-0000000000d1'; dc uuid := '20000000-0000-0000-0000-0000000000d3';
begin
  perform pg_temp.as_user(own, 'aal2');
  perform public.mgmt_attendance_site_save(null, 'Test Shop', 10, 20, 100, true, 'first place', gen_random_uuid());
  perform public.mgmt_attendance_auto_set(true, 'switch on', gen_random_uuid());
  reset role;

  -- a phone with history: it reported a problem, so the append-only log refers to it
  perform pg_temp.as_user(ua);
  perform public.app_device_register(da, repeat('a', 40), '1.0', false);
  sa := public.app_device_attendance_enroll(da) ->> 'secret';
  reset role;
  perform public.app_attendance_health(da, pg_temp.hash(sa), 'location_off', 0);
  perform pg_temp.ok((select count(*) from public.mgmt_attendance_tracking_log where device_id = da) = 1, 'the phone has tracking history');

  -- a phone with no history
  perform pg_temp.as_user(uc);
  perform public.app_device_register(dc, repeat('c', 40), '1.0', false);
  sc := public.app_device_attendance_enroll(dc) ->> 'secret';
  reset role;

  -- someone else cannot sign a phone out
  perform pg_temp.as_user(uc);
  perform public.app_device_unregister(da);
  reset role;
  perform pg_temp.ok((select attendance_secret_hash from public.app_devices where id = da) = pg_temp.hash(sa) and (select fcm_token from public.app_devices where id = da) is not null,
                     'another person cannot sign a phone out');

  -- the person signs out
  perform pg_temp.as_user(ua);
  perform public.app_device_unregister(da);
  reset role;
  perform pg_temp.ok(exists (select 1 from public.app_devices where id = da), 'a phone with history keeps its row (the history needs it)');
  perform pg_temp.ok((select fcm_token is null and widget_secret_hash is null and attendance_secret_hash is null and attendance_next_hashes = '{}'
                             and health_state is null and health_at is null and health_pending is null from public.app_devices where id = da),
                     'but forgets its push address, keys and health report');
  perform pg_temp.ok(public.app_attendance_event(da, pg_temp.hash(sa), gen_random_uuid(), 'in', now(), 10.0005, 20, 12, false) is null, 'its old attendance key no longer records');
  perform pg_temp.ok(public.app_attendance_health(da, pg_temp.hash(sa), null, 0) is null, 'and no longer reports');
  perform pg_temp.ok((select count(*) from public.mgmt_attendance_tracking_log where device_id = da) = 1, 'the history is untouched');
  perform pg_temp.as_user(ua);
  perform public.app_device_unregister(da); -- again: nothing to do, no error
  reset role;

  -- the same phone can be used again by the same or another person
  perform pg_temp.as_user(uc);
  perform public.app_device_register(da, repeat('d', 40), '1.1', false);
  reset role;
  perform pg_temp.ok((select user_id from public.app_devices where id = da) = uc and (select attendance_secret_hash from public.app_devices where id = da) is null,
                     'another person signing in on it starts with no key');

  -- a phone with no history is deleted as before
  perform pg_temp.as_user(uc);
  perform public.app_device_unregister(dc);
  reset role;
  perform pg_temp.ok(not exists (select 1 from public.app_devices where id = dc), 'a phone with no history is deleted, as before');
  perform pg_temp.ok(public.app_attendance_event(dc, pg_temp.hash(sc), gen_random_uuid(), 'in', now(), 10.0005, 20, 12, false) is null, 'and its key is gone');
end $t$;
rollback;
