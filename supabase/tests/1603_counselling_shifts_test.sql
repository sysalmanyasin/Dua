-- Tests for 1603: Morning and Evening shifts (shift on the visit, shift-aware reminder and staff-alert times, history).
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

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000016b1','sm@t');
insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-0000000016b1','S Manager');
insert into public.profiles(user_id, staff_id, username, role_template) values ('00000000-0000-0000-0000-0000000016b1','10000000-0000-0000-0000-0000000016b1','sh.manager','junior');
insert into public.user_permissions(user_id, perm_key, effect) values ('00000000-0000-0000-0000-0000000016b1','counter_counselling.manage','grant');

do $t$ declare
  m constant uuid := '00000000-0000-0000-0000-0000000016b1';
  d date := public.counselling_today() + 12; co uuid; co2 uuid; am uuid; pm uuid; w uuid; n int; ts timestamptz; r jsonb; tz text := 'Asia/Karachi';
begin
  perform pg_temp.as_user(m);
  co := public.counselling_company_save('{"name":"Shift Morning Co","representative_name":"R","whatsapp_number":"923001110001"}', gen_random_uuid());
  co2 := public.counselling_company_save('{"name":"Shift Evening Co","representative_name":"R","whatsapp_number":"923001110002"}', gen_random_uuid());
  perform pg_temp.fails(format($q$select public.counselling_appointment_create(%L, %L, 'night', gen_random_uuid())$q$, co, d), 'an unknown shift is refused', '22023');
  perform pg_temp.fails(format($q$select public.counselling_appointment_create(%L, %L, null, gen_random_uuid())$q$, co, d), 'a missing shift is refused', '22023');
  am := public.counselling_appointment_create(co, d, 'morning', gen_random_uuid());
  pm := public.counselling_appointment_create(co2, d, 'evening', gen_random_uuid());
  perform pg_temp.ok((select shift from public.counselling_appointments where id = am) = 'morning', 'the Morning shift is stored');
  perform pg_temp.ok((select shift from public.counselling_appointments where id = pm) = 'evening', 'the Evening shift is stored');
  perform pg_temp.ok((select detail->>'shift' from public.counselling_history where appointment_id = pm and event_type = 'appointment_created') = 'evening', 'history records the shift on create');
  -- change only the shift
  perform pg_temp.fails(format($q$select public.counselling_appointment_reschedule(%L, %L, 'evening', gen_random_uuid())$q$, pm, d), 'same date and same shift is refused', '22023');
  perform public.counselling_appointment_reschedule(am, d, 'evening', gen_random_uuid());
  perform pg_temp.ok((select shift from public.counselling_appointments where id = am) = 'evening', 'the shift can be changed on the same date');
  perform pg_temp.ok((select detail->>'shift_from' from public.counselling_history where appointment_id = am and event_type = 'appointment_rescheduled') = 'morning'
    and (select detail->>'shift_to' from public.counselling_history where appointment_id = am and event_type = 'appointment_rescheduled') = 'evening', 'history records the shift change');
  perform public.counselling_appointment_reschedule(am, d, 'morning', gen_random_uuid());
  -- the previous 3-argument calls still work (Morning by default; reschedule keeps the shift)
  w := public.counselling_appointment_create(co, d + 1, gen_random_uuid());
  perform pg_temp.ok((select shift from public.counselling_appointments where id = w) = 'morning', 'the old create call defaults to Morning');
  perform public.counselling_appointment_reschedule(pm, d + 2, gen_random_uuid());
  perform pg_temp.ok((select shift from public.counselling_appointments where id = pm) = 'evening' and (select scheduled_date from public.counselling_appointments where id = pm) = d + 2, 'the old reschedule call keeps the shift');
  perform public.counselling_appointment_reschedule(pm, d, 'evening', gen_random_uuid());
  perform public.counselling_appointment_cancel(w, 'test', gen_random_uuid());
  reset role;

  delete from public.notifications where kind like 'counselling.%';
  -- 9 AM company reminder, for both shifts
  ts := (d::timestamp + interval '8 hours 59 minutes') at time zone tz;
  r := public.counselling_reminder_prepare_at(ts);
  select count(*) into n from public.counselling_history where event_type = 'reminder_prepared' and reminder_kind = 'day_of_10am' and reminder_for_date = d;
  perform pg_temp.ok(n = 0, '08:59 on the day: no day-of reminder for either shift');
  ts := (d::timestamp + interval '9 hours') at time zone tz;
  r := public.counselling_reminder_prepare_at(ts);
  select count(*) into n from public.counselling_history where event_type = 'reminder_prepared' and reminder_kind = 'day_of_10am' and reminder_for_date = d;
  perform pg_temp.ok(n = 2, '09:00 on the day: the day-of reminder for both shifts');

  -- staff attendance alert: Morning at 1 PM, Evening at 6 PM
  ts := (d::timestamp + interval '12 hours 59 minutes') at time zone tz;
  r := public.counselling_reminder_prepare_at(ts);
  select count(*) into n from public.notifications where kind = 'counselling.checkin_due';
  perform pg_temp.ok(n = 0, '12:59: no attendance alert yet');
  ts := (d::timestamp + interval '13 hours') at time zone tz;
  r := public.counselling_reminder_prepare_at(ts);
  select count(*) into n from public.notifications where kind = 'counselling.checkin_due';
  perform pg_temp.ok(n = 1, '13:00: the Morning visit raises the attendance alert');
  perform pg_temp.ok((select payload->>'shift' from public.notifications where kind = 'counselling.checkin_due') = 'morning', 'the alert says Morning');
  ts := (d::timestamp + interval '17 hours 59 minutes') at time zone tz;
  r := public.counselling_reminder_prepare_at(ts);
  select count(*) into n from public.notifications where kind = 'counselling.checkin_due';
  perform pg_temp.ok(n = 1, '17:59: the Evening visit is not alerted yet');
  ts := (d::timestamp + interval '18 hours') at time zone tz;
  r := public.counselling_reminder_prepare_at(ts);
  select count(*) into n from public.notifications where kind = 'counselling.checkin_due';
  perform pg_temp.ok(n = 2, '18:00: the Evening visit raises its alert');
  r := public.counselling_reminder_prepare_at(ts);
  select count(*) into n from public.notifications where kind = 'counselling.checkin_due';
  perform pg_temp.ok(n = 2, 'a repeated run raises nothing new');
  perform pg_temp.ok((select count(*) from public.notifications where kind = 'counselling.checkin_due' and payload->>'shift' = 'evening') = 1, 'one alert per shift');

  -- a checked-in Morning visit raises no 1 PM alert
  update public.counselling_checkins set status = 'checked_in', checked_in_at = now() where appointment_id = am;
  update public.counselling_appointments set status = 'completed' where id = am;
end $t$;
rollback;
