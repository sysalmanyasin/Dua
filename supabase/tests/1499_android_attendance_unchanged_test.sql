-- 1499_android_attendance_unchanged_test: the exposure-guard style test for Android after iPhone attendance (1406) joined the same system.
-- It does not test iPhone behaviour (1406 does). It pins what the Android app relies on, so a later iPhone change cannot break it quietly:
--   * the database calls the app makes keep their exact arguments and their grants,
--   * an Android phone's answers, key and history rows look exactly as before while an iPhone exists next to it,
--   * an iPhone's activity never touches an Android person's key or rows (and the other way round).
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
create function pg_temp.sig(fn text) returns text language sql as $$
  select string_agg(pg_get_function_identity_arguments(p.oid) || ' -> ' || pg_get_function_result(p.oid) || ' | anon=' ||
         has_function_privilege('anon', p.oid, 'execute') || ' auth=' || has_function_privilege('authenticated', p.oid, 'execute') ||
         ' svc=' || has_function_privilege('service_role', p.oid, 'execute'), '; ')
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = fn $$;

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000a1','a@t'),('00000000-0000-0000-0000-0000000000b1','j@t'),
  ('00000000-0000-0000-0000-0000000000c1','s@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1','owner','Test Owner');
insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-000000000001','Android Person'),('10000000-0000-0000-0000-000000000002','Iphone Person');
insert into public.profiles(user_id, staff_id, username, role_template) values
  ('00000000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-000000000001','junior1','junior'),
  ('00000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-000000000002','senior1','senior');
insert into public.user_permissions(user_id, perm_key, effect) values
  ('00000000-0000-0000-0000-0000000000b1', 'attendance.check_in', 'grant'), ('00000000-0000-0000-0000-0000000000c1', 'attendance.check_in', 'grant');

-- the contract the Android app is built on: exact arguments, results and who may call
do $t$ begin
  perform pg_temp.ok(pg_temp.sig('app_attendance_event') =
    'p_device_id uuid, p_secret_hash text, p_event_id uuid, p_kind text, p_at timestamp with time zone, p_lat numeric, p_lng numeric, p_accuracy numeric, p_mock boolean -> jsonb | anon=false auth=false svc=true',
    'app_attendance_event: same nine arguments, service role only');
  perform pg_temp.ok(pg_temp.sig('app_attendance_health') =
    'p_device_id uuid, p_secret_hash text, p_state text, p_pending integer -> jsonb | anon=false auth=false svc=true',
    'app_attendance_health: same arguments, service role only');
  perform pg_temp.ok(pg_temp.sig('app_device_attendance_enroll') = 'p_device_id uuid -> jsonb | anon=false auth=true svc=false',
    'app_device_attendance_enroll: same argument, signed-in people only');
  perform pg_temp.ok(pg_temp.sig('app_device_register') =
    'p_device_id uuid, p_fcm_token text, p_app_version text, p_want_widget boolean -> jsonb | anon=false auth=true svc=false',
    'app_device_register: same arguments, signed-in people only');
  perform pg_temp.ok(pg_temp.sig('app_device_unregister') = 'p_device_id uuid -> void | anon=false auth=true svc=false', 'app_device_unregister is unchanged');
  perform pg_temp.ok(pg_temp.sig('app_widget_clear') = 'p_device_id uuid -> void | anon=false auth=true svc=false', 'app_widget_clear is unchanged');
  perform pg_temp.ok(pg_temp.sig('app_widget_today') = 'p_device_id uuid, p_secret_hash text -> jsonb | anon=false auth=false svc=true', 'app_widget_today is unchanged');
  perform pg_temp.ok(pg_temp.sig('mgmt_attendance_my_site') = ' -> jsonb | anon=false auth=true svc=false', 'mgmt_attendance_my_site is unchanged');
  -- every column of the history the owner already read is still there (iPhone only added platform at the end)
  perform pg_temp.ok((select array_agg(column_name::text order by ordinal_position) from information_schema.columns
                       where table_schema = 'public' and table_name = 'mgmt_attendance_auto_events') @>
    array['event_id','staff_id','device_id','kind','event_at','received_at','outcome','reason','attendance_id','latitude','longitude','accuracy_m','distance_m','mock_location'],
    'the event history keeps every column it had');
  perform pg_temp.ok((select array_agg(column_name::text order by ordinal_position) from information_schema.columns
                       where table_schema = 'public' and table_name = 'mgmt_attendance_auto_events') [1:14] =
    array['event_id','staff_id','device_id','kind','event_at','received_at','outcome','reason','attendance_id','latitude','longitude','accuracy_m','distance_m','mock_location'],
    'and in the same order, so the new platform column is last');
end $t$;

-- place centre 10, 20 (radius 100 m): 0.0005 degrees of latitude is about 55 m, 0.002 about 222 m
do $t$ declare
  v jsonb; n int; site uuid; ios uuid; ios_secret text; tok text; sa text; before_row public.app_devices; after_row public.app_devices;
  adev uuid := '20000000-0000-0000-0000-0000000000d1';
  own uuid := '00000000-0000-0000-0000-0000000000a1'; ua uuid := '00000000-0000-0000-0000-0000000000b1'; ui uuid := '00000000-0000-0000-0000-0000000000c1';
  s_a uuid := '10000000-0000-0000-0000-000000000001'; s_i uuid := '10000000-0000-0000-0000-000000000002';
  t0 timestamptz := now() - interval '5 hours'; ia jsonb; ib jsonb;
begin
  perform pg_temp.as_user(own, 'aal2');
  site := (public.mgmt_attendance_site_save(null, 'Test Shop', 10, 20, 100, true, 'first place', gen_random_uuid()) ->> 'id')::uuid;
  perform public.mgmt_attendance_auto_set(true, 'switch on', gen_random_uuid());
  reset role;

  -- an Android phone, enrolled exactly as the app does it
  perform pg_temp.as_user(ua);
  perform public.app_device_register(adev, repeat('a', 40), '1.0', false);
  v := public.app_device_attendance_enroll(adev);
  sa := v ->> 'secret';
  perform pg_temp.ok(length(sa) = 64 and (select array_agg(k order by k) from jsonb_object_keys(v) k) = array['secret'], 'enrolling answers with the secret only');
  perform pg_temp.ok((public.mgmt_attendance_my_site() ->> 'auto_enabled')::boolean is true, 'the phone is told the switch is on');
  reset role;

  -- an iPhone for the OTHER person, enrolled by the owner
  perform pg_temp.as_user(own, 'aal2');
  tok := public.mgmt_attendance_ios_enrol_create(s_i, false, 'new iphone', gen_random_uuid()) ->> 'token';
  reset role;
  v := public.app_ios_enrol_consume(pg_temp.hash(tok), 'iPhone');
  ios := (v ->> 'device_id')::uuid; ios_secret := v ->> 'secret';

  -- Android events while the iPhone exists
  v := public.app_attendance_event(adev, pg_temp.hash(sa), gen_random_uuid(), 'in', t0, 10.0005, 20, 12, false);
  perform pg_temp.ok(v ->> 'status' = 'accepted' and v ->> 'kind' = 'in', 'an Android arrival is recorded');
  perform pg_temp.ok(not (v ? 'next_secret'), 'its answer has no rolling secret');
  perform pg_temp.ok((select array_agg(k order by k) from jsonb_object_keys(v) k) = array['at','distance_m','kind','place','reason','status'],
    'its answer has exactly the fields the app read before (status, reason, kind, at, distance_m, place)');
  v := public.app_attendance_event(adev, pg_temp.hash(sa), gen_random_uuid(), 'in', t0 + interval '5 minutes', 10.0005, 20, 12, false);
  perform pg_temp.ok(v ->> 'status' = 'ignored' and v ->> 'reason' = 'already_in', 'a repeated arrival is ignored, as before');
  v := public.app_attendance_event(adev, pg_temp.hash(sa), gen_random_uuid(), 'out', t0 + interval '10 minutes', 10.0005, 20, 12, false);
  perform pg_temp.ok(v ->> 'status' = 'rejected' and v ->> 'reason' = 'still_inside', 'Android leaving is still measured against the plain radius (55 m is still inside)');
  v := public.app_attendance_event(adev, pg_temp.hash(sa), gen_random_uuid(), 'out', t0 + interval '20 minutes', 10.0005, 20, 12, true);
  perform pg_temp.ok(v ->> 'status' = 'rejected' and v ->> 'reason' = 'mock_location', 'an Android fake location is still refused');
  v := public.app_attendance_event(adev, pg_temp.hash(sa), gen_random_uuid(), 'out', t0 + interval '30 minutes', 10.0005, 20, 500, false);
  perform pg_temp.ok(v ->> 'status' = 'rejected' and v ->> 'reason' = 'weak_signal', 'an Android weak fix is still refused');
  v := public.app_attendance_event(adev, pg_temp.hash(sa), gen_random_uuid(), 'out', t0 + interval '40 minutes', 10.002, 20, 12, false);
  perform pg_temp.ok(v ->> 'status' = 'accepted', 'an Android departure outside the radius is recorded');

  -- the phone's tracking report
  v := public.app_attendance_health(adev, pg_temp.hash(sa), null, 0);
  perform pg_temp.ok(v = '{"status": "on"}'::jsonb, 'the tracking report is answered {status: on}, nothing more');
  v := public.app_attendance_health(adev, pg_temp.hash(sa), 'location_off', 2);
  perform pg_temp.ok(v = '{"status": "on"}'::jsonb, 'a problem report is answered the same way');
  perform pg_temp.ok((select count(*) from public.notifications where kind = 'attendance.tracking_off') = 1, 'and still alerts the owner once');

  -- wrong secrets on Android: nothing is counted, nothing alerts, nothing rolls
  for n in 1..5 loop
    perform pg_temp.ok(public.app_attendance_event(adev, pg_temp.hash('wrong' || n), gen_random_uuid(), 'in', now(), 10, 20, 12, false) is null, 'wrong Android secret ' || n || ' is refused');
  end loop;
  perform pg_temp.ok(public.app_attendance_health(adev, pg_temp.hash('wrong'), null, 0) is null, 'a wrong secret on the tracking report is refused');
  select * into after_row from public.app_devices where id = adev;
  perform pg_temp.ok(after_row.attendance_secret_hash = pg_temp.hash(sa) and after_row.attendance_next_hashes = '{}'
                     and after_row.stale_secret_count = 0 and after_row.stale_secret_at is null and after_row.platform = 'android',
                     'the Android key never rolled, nothing was counted, and the row is still an Android row');
  perform pg_temp.ok(not exists (select 1 from public.notifications where kind in ('attendance.key_refused', 'attendance.ios_rejects')),
                     'no iPhone alert was raised by Android activity');
  perform pg_temp.ok(after_row.test_ok_at is null and after_row.confirmed_at is null and after_row.revoked_at is null and after_row.device_name is null,
                     'no iPhone setup field was filled on the Android row');

  -- the iPhone works beside it and does not touch the Android row
  select * into before_row from public.app_devices where id = adev;
  v := public.app_attendance_event(ios, pg_temp.hash(ios_secret), gen_random_uuid(), 'in', t0 + interval '2 hours', 10.0005, 20, 12, false);
  perform pg_temp.ok(v ->> 'status' = 'accepted' and v ? 'next_secret', 'the iPhone is recorded and gets its rolling secret');
  select * into after_row from public.app_devices where id = adev;
  perform pg_temp.ok(to_jsonb(before_row) = to_jsonb(after_row), 'the Android device row is byte for byte the same after iPhone activity');
  perform pg_temp.ok(public.app_attendance_event(ios, pg_temp.hash(sa), gen_random_uuid(), 'out', now(), 10.002, 20, 12, false) is null,
                     'the Android secret does not open the iPhone');
  perform pg_temp.ok(public.app_attendance_event(adev, pg_temp.hash(ios_secret), gen_random_uuid(), 'out', now(), 10.002, 20, 12, false) is null,
                     'and the iPhone secret does not open the Android phone');
  perform pg_temp.ok((select count(*) from public.mgmt_attendance_auto_events where staff_id = s_a and platform = 'android') = (select count(*) from public.mgmt_attendance_auto_events where staff_id = s_a),
                     'every history row of the Android person is an Android row');

  -- what the owner sees keeps its old shape for the Android phone
  perform pg_temp.as_user(own, 'aal2');
  v := public.mgmt_attendance_health();
  reset role;
  select p into ia from jsonb_array_elements(v -> 'people') p where p ->> 'staff_id' = s_a::text;
  select p into ib from jsonb_array_elements(v -> 'people') p where p ->> 'staff_id' = s_i::text;
  perform pg_temp.ok(ia -> 'phone' ->> 'state' = 'location_off' and (ia -> 'phone' ->> 'pending')::int = 2 and ia -> 'phone' ->> 'reported_at' is not null,
                     'the Android phone still shows its state, its waiting events and when it reported');
  perform pg_temp.ok(ia -> 'phone' ->> 'platform' = 'android' and ib -> 'phone' ->> 'platform' = 'ios_shortcuts', 'each phone says what it is');
  perform pg_temp.ok(ib -> 'phone' ->> 'state' is null and ib -> 'phone' ->> 'reported_at' is null, 'an iPhone never shows a tracking state it cannot have');
  perform pg_temp.ok((v ->> 'auto_enabled')::boolean is true and jsonb_typeof(v -> 'people') = 'array', 'the list keeps its top-level fields');
  perform pg_temp.ok((ia ->> 'at_work')::boolean is not null and ia ? 'name' and ia ? 'staff_id', 'and each person keeps name, staff_id and at_work');

  -- the app's other calls still work for the Android person
  perform pg_temp.as_user(ua);
  perform public.app_device_register(adev, repeat('b', 40), '1.1', false);
  v := public.app_device_attendance_enroll(adev); -- a new key replaces the old one
  reset role;
  perform pg_temp.ok((select app_version from public.app_devices where id = adev) = '1.1', 'the Android app can register again (new version)');
  perform pg_temp.ok(v ->> 'secret' <> sa, 'and ask for a new key, which differs from the old one');
  perform pg_temp.ok(public.app_attendance_event(adev, pg_temp.hash(sa), gen_random_uuid(), 'in', now(), 10.0005, 20, 12, false) is null, 'the old Android key stops working');
  perform pg_temp.ok(public.app_attendance_event(adev, pg_temp.hash(v ->> 'secret'), gen_random_uuid(), 'in', now(), 10.0005, 20, 12, false) ->> 'status' = 'accepted', 'and the new one records');
  perform pg_temp.as_user(ua);
  perform public.app_widget_clear(adev);
  perform public.app_device_unregister(adev);
  reset role;
  perform pg_temp.ok(not exists (select 1 from public.app_devices where id = adev and (attendance_secret_hash is not null or fcm_token is not null or widget_secret_hash is not null)),
                     'signing out leaves no working key or push address on the Android device (the row itself goes unless history needs it, see 1407)');
  perform pg_temp.ok(public.app_attendance_event(adev, pg_temp.hash(v ->> 'secret'), gen_random_uuid(), 'out', now(), 10.002, 20, 12, false) is null, 'and its key no longer records');
  perform pg_temp.ok(exists (select 1 from public.app_devices where id = ios and revoked_at is null and user_id = ui), 'the iPhone is untouched by the Android sign-out and still active');
end $t$;
rollback;
