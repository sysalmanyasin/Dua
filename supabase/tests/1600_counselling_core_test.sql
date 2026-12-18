-- Tests for 1600: Counter Counselling tables, RLS, permission-checked RPCs, idempotency, reminders (Asia/Karachi), append-only history.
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

insert into auth.users(id, email) values
 ('00000000-0000-0000-0000-0000000016a1','m@t'),('00000000-0000-0000-0000-0000000016a2','v@t'),('00000000-0000-0000-0000-0000000016a3','n@t');
insert into public.staff(id, full_name) values
 ('10000000-0000-0000-0000-0000000016a1','C Manager'),('10000000-0000-0000-0000-0000000016a2','C Viewer'),('10000000-0000-0000-0000-0000000016a3','C Nobody');
insert into public.profiles(user_id, staff_id, username, role_template) values
 ('00000000-0000-0000-0000-0000000016a1','10000000-0000-0000-0000-0000000016a1','cc.manager','junior'),
 ('00000000-0000-0000-0000-0000000016a2','10000000-0000-0000-0000-0000000016a2','cc.viewer','junior'),
 ('00000000-0000-0000-0000-0000000016a3','10000000-0000-0000-0000-0000000016a3','cc.nobody','junior');
insert into public.user_permissions(user_id, perm_key, effect) values
 ('00000000-0000-0000-0000-0000000016a1','counter_counselling.manage','grant'),
 ('00000000-0000-0000-0000-0000000016a2','counter_counselling.view','grant');

select pg_temp.ok((select count(*) from public.permissions where key in ('counter_counselling.view','counter_counselling.manage')) = 2, 'both permissions are seeded');

do $t$ declare
  m constant uuid := '00000000-0000-0000-0000-0000000016a1'; v constant uuid := '00000000-0000-0000-0000-0000000016a2'; n constant uuid := '00000000-0000-0000-0000-0000000016a3';
  d date := public.counselling_today(); co uuid; co2 uuid; ap uuid; ap2 uuid; k uuid; cnt int; r jsonb; ts timestamptz; ts2 timestamptz; ck public.counselling_checkins;
  tz text := 'Asia/Karachi';
begin
  -- no permission: nothing readable, nothing writable
  perform pg_temp.as_user(n);
  perform pg_temp.fails($q$select public.counselling_company_save('{"name":"X","representative_name":"R","whatsapp_number":"923001234567"}', gen_random_uuid())$q$, 'no-permission user cannot save a company', '42501');
  perform pg_temp.fails($q$select public.counselling_reminder_prepare()$q$, 'no-permission user cannot prepare reminders', '42501');
  select count(*) into cnt from public.counselling_companies; perform pg_temp.ok(cnt = 0, 'no-permission user reads no companies');
  reset role;
  -- view only: reads allowed, writes refused
  perform pg_temp.as_user(v);
  perform pg_temp.fails($q$select public.counselling_company_save('{"name":"X","representative_name":"R","whatsapp_number":"923001234567"}', gen_random_uuid())$q$, 'view-only user cannot save a company', '42501');
  perform pg_temp.fails(format($q$select public.counselling_appointment_create(%L, current_date + 1, 'evening', gen_random_uuid())$q$, gen_random_uuid()), 'view-only user cannot create an appointment', '42501');
  perform pg_temp.fails($q$select public.counselling_checkin_record(gen_random_uuid(), gen_random_uuid())$q$, 'view-only user cannot record a check-in', '42501');
  perform pg_temp.fails($q$select public.counselling_reminder_mark_sent(gen_random_uuid(), 'day_of_10am', gen_random_uuid())$q$, 'view-only user cannot log a sent reminder', '42501');
  reset role;

  -- company save + idempotency + validation
  perform pg_temp.as_user(m);
  k := gen_random_uuid();
  co := public.counselling_company_save('{"name":"Alpha Test Co","representative_name":"Rep One","whatsapp_number":"+92 300 1234567"}', k);
  perform pg_temp.ok(public.counselling_company_save('{"name":"Alpha Test Co","representative_name":"Rep One","whatsapp_number":"+92 300 1234567"}', k) = co, 'same key returns the same company');
  select count(*) into cnt from public.counselling_companies; perform pg_temp.ok(cnt = 1, 'the same key created one company');
  perform pg_temp.ok((select whatsapp_number from public.counselling_companies where id = co) = '923001234567', 'number stored as digits only');
  perform pg_temp.fails($q$select public.counselling_company_save('{"name":"Bad","representative_name":"R","whatsapp_number":"12"}', gen_random_uuid())$q$, 'short number refused', '22023');
  perform pg_temp.fails($q$select public.counselling_company_save('{"name":"alpha test co","representative_name":"R","whatsapp_number":"923001234568"}', gen_random_uuid())$q$, 'duplicate company name refused', '23505');
  co2 := public.counselling_company_save('{"name":"Beta Test Co","representative_name":"Rep Two","whatsapp_number":"923009876543"}', gen_random_uuid());
  -- direct writes are refused
  perform pg_temp.fails($q$insert into public.counselling_companies(name, representative_name, whatsapp_number) values ('Z','Z','923001112222')$q$, 'no direct insert', '42501');
  perform pg_temp.fails($q$update public.counselling_companies set name = 'Z'$q$, 'no direct update', '42501');
  perform pg_temp.fails($q$delete from public.counselling_history$q$, 'no direct delete of history', '42501');

  -- appointments
  k := gen_random_uuid();
  ap := public.counselling_appointment_create(co, d + 3, 'evening', k);
  perform pg_temp.ok(public.counselling_appointment_create(co, d + 3, 'evening', k) = ap, 'same key returns the same appointment');
  select count(*) into cnt from public.counselling_appointments; perform pg_temp.ok(cnt = 1, 'one appointment created');
  perform pg_temp.ok((select count(*) from public.counselling_checkins where appointment_id = ap and status = 'pending') = 1, 'a pending check-in row exists');
  perform pg_temp.fails(format($q$select public.counselling_appointment_create(%L, %L, 'evening', gen_random_uuid())$q$, co, d + 3), 'same company same day refused', '23505');
  perform pg_temp.fails(format($q$select public.counselling_appointment_create(%L, %L, 'evening', gen_random_uuid())$q$, co, d - 1), 'past date refused', '22023');
  perform pg_temp.ok((select scheduled_month from public.counselling_appointments where id = ap) = date_trunc('month', (d + 3)::timestamp)::date, 'month is derived from the date');
  perform pg_temp.ok(public.counselling_appointment_reschedule(ap, d + 5, 'evening', gen_random_uuid()) = ap, 'reschedule works');
  perform pg_temp.fails(format($q$select public.counselling_appointment_reschedule(%L, %L, 'evening', gen_random_uuid())$q$, ap, d + 5), 'reschedule to the same date refused', '22023');
  perform pg_temp.ok((select scheduled_date from public.counselling_appointments where id = ap) = d + 5, 'date moved');
  ap2 := public.counselling_appointment_create(co2, d + 4, 'evening', gen_random_uuid());
  perform public.counselling_appointment_cancel(ap2, 'test', gen_random_uuid());
  perform pg_temp.ok((select status from public.counselling_appointments where id = ap2) = 'cancelled', 'cancel works');
  perform pg_temp.fails(format($q$select public.counselling_appointment_cancel(%L, null, gen_random_uuid())$q$, ap2), 'cancelled cannot be cancelled again', '22023');
  perform pg_temp.fails(format($q$select public.counselling_appointment_reschedule(%L, %L, 'evening', gen_random_uuid())$q$, ap2, d + 6), 'cancelled cannot be rescheduled', '22023');
  perform pg_temp.fails(format($q$select public.counselling_checkin_record(%L, gen_random_uuid())$q$, ap), 'cannot check in before the appointment day', '22023');
  reset role;

  -- history so far
  perform pg_temp.ok((select count(*) from public.counselling_history where event_type = 'company_created') = 2, 'history: two company_created');
  perform pg_temp.ok((select count(*) from public.counselling_history where event_type = 'appointment_created') = 2, 'history: two appointment_created');
  perform pg_temp.ok((select detail->>'to' from public.counselling_history where event_type = 'appointment_rescheduled') = (d + 5)::text, 'history keeps the reschedule target');
  perform pg_temp.ok((select count(*) from public.counselling_history where event_type = 'appointment_cancelled') = 1, 'history: one cancel');
  begin update public.counselling_history set detail = '{}'; raise exception 'FAIL: update allowed'; exception when sqlstate '42501' then raise notice 'pass (refused): history cannot be updated even by the owner role'; end;
  begin delete from public.counselling_history; raise exception 'FAIL: delete allowed'; exception when sqlstate '42501' then raise notice 'pass (refused): history cannot be deleted'; end;

  -- reminder windows (Asia/Karachi). Appointment ap is on d + 5.
  ts := ((d + 4)::timestamp + interval '15 hours 59 minutes 59 seconds') at time zone tz;
  r := public.counselling_reminder_prepare_at(ts); perform pg_temp.ok((r->>'prepared')::int = 0, '15:59:59 the day before: nothing prepared');
  ts := ((d + 4)::timestamp + interval '16 hours') at time zone tz;
  r := public.counselling_reminder_prepare_at(ts); perform pg_temp.ok((r->>'prepared')::int = 1, '16:00 the day before: prev_day_4pm prepared');
  r := public.counselling_reminder_prepare_at(ts + interval '1 hour'); perform pg_temp.ok((r->>'prepared')::int = 0, 'a repeat run prepares nothing new');
  perform pg_temp.ok((select count(*) from public.counselling_history where event_type = 'reminder_prepared') = 1, 'one prepared record only');
  ts := ((d + 5)::timestamp + interval '8 hours 59 minutes') at time zone tz;
  r := public.counselling_reminder_prepare_at(ts); perform pg_temp.ok((r->>'prepared')::int = 0, '08:59 on the day: nothing');
  ts := ((d + 5)::timestamp + interval '9 hours') at time zone tz;
  r := public.counselling_reminder_prepare_at(ts); perform pg_temp.ok((r->>'prepared')::int = 1, '09:00 on the day: day_of_10am prepared');
  ts := ((d + 5)::timestamp + interval '17 hours 59 minutes') at time zone tz;
  r := public.counselling_reminder_prepare_at(ts); perform pg_temp.ok((r->>'prepared')::int = 0, '17:59 on the day: no check-in reminder yet');
  ts := ((d + 5)::timestamp + interval '18 hours') at time zone tz;
  r := public.counselling_reminder_prepare_at(ts); perform pg_temp.ok((r->>'prepared')::int = 1, '18:00 unchecked: checkin_6pm prepared');
  r := public.counselling_reminder_prepare_at(ts); perform pg_temp.ok((r->>'prepared')::int = 0, 'repeat at 18:00: still nothing new');
  perform pg_temp.ok((select reminder_status from public.counselling_checkins where appointment_id = ap) = 'prepared', 'check-in reminder status is prepared');
  perform pg_temp.ok((select count(*) from public.counselling_history where event_type = 'reminder_prepared') = 3, 'three prepared records in total, no duplicates');
  perform pg_temp.ok((select count(*) from public.counselling_history where appointment_id = ap2 and event_type = 'reminder_prepared') = 0, 'a cancelled appointment gets no reminders');

  -- marking sent
  perform pg_temp.as_user(m);
  k := gen_random_uuid();
  perform pg_temp.ok(public.counselling_reminder_mark_sent(ap, 'day_of_10am', k) is true, 'sent is logged');
  perform pg_temp.ok(public.counselling_reminder_mark_sent(ap, 'day_of_10am', k) is true, 'the same key is answered again');
  perform pg_temp.ok(public.counselling_reminder_mark_sent(ap, 'day_of_10am', gen_random_uuid()) is false, 'a second send of the same reminder logs nothing');
  perform pg_temp.ok((select count(*) from public.counselling_history where event_type = 'reminder_sent' and reminder_kind = 'day_of_10am') = 1, 'exactly one sent record');
  perform pg_temp.fails(format($q$select public.counselling_reminder_mark_sent(%L, 'checkin_6pm', gen_random_uuid())$q$, ap), 'the 6 PM reminder is for staff and cannot be marked as sent to the company', '22023');
  perform pg_temp.ok((select reminder_status from public.counselling_checkins where appointment_id = ap) = 'prepared', 'check-in reminder status stays prepared');
  perform pg_temp.fails(format($q$select public.counselling_reminder_mark_sent(%L, 'prev_day_4pm', gen_random_uuid())$q$, ap2), 'cannot mark sent for a cancelled appointment', '22023');
  perform pg_temp.fails(format($q$select public.counselling_reminder_mark_sent(%L, 'nope', gen_random_uuid())$q$, ap), 'unknown reminder refused', '22023');
  reset role;

  -- a checked-in company gets no 6 PM reminder: move ap2-like case with a fresh appointment today
  perform pg_temp.as_user(m);
  ap2 := public.counselling_appointment_create(co2, d, 'evening', gen_random_uuid());
  perform pg_temp.ok(public.counselling_checkin_record(ap2, gen_random_uuid()) is not null, 'check-in recorded on the day');
  ts2 := (select checked_in_at from public.counselling_checkins where appointment_id = ap2);
  perform pg_temp.ok(public.counselling_checkin_record(ap2, gen_random_uuid()) = ts2, 'a second check-in keeps the first time');
  perform pg_temp.ok((select status from public.counselling_appointments where id = ap2) = 'completed', 'check-in completes the appointment');
  perform pg_temp.ok((select count(*) from public.counselling_history where appointment_id = ap2 and event_type = 'checkin_recorded') = 1, 'one checkin_recorded row');
  perform pg_temp.ok((select count(*) from public.counselling_history where appointment_id = ap2 and event_type = 'appointment_status_changed') = 1, 'one status change row');
  reset role;
  ts := (d::timestamp + interval '18 hours 30 minutes') at time zone tz;
  r := public.counselling_reminder_prepare_at(ts);
  perform pg_temp.ok((select count(*) from public.counselling_history where appointment_id = ap2 and reminder_kind = 'checkin_6pm') = 0, 'the 6 PM reminder is skipped once checked in');

  -- missed sweep: ap is on d + 5; run the clock two days after it
  ts := ((d + 7)::timestamp + interval '9 hours') at time zone tz;
  r := public.counselling_reminder_prepare_at(ts); perform pg_temp.ok((r->>'missed')::int = 1, 'an unattended past appointment is marked missed');
  perform pg_temp.ok((select status from public.counselling_checkins where appointment_id = ap) = 'missed', 'check-in status is missed');
  r := public.counselling_reminder_prepare_at(ts); perform pg_temp.ok((r->>'missed')::int = 0 and (select count(*) from public.counselling_history where event_type = 'checkin_missed') = 1, 'missed is recorded once');

  -- inactive company: no reminders; deactivation is logged
  perform pg_temp.as_user(m);
  perform public.counselling_company_save(jsonb_build_object('id', co2, 'name', 'Beta Test Co', 'representative_name', 'Rep Two', 'whatsapp_number', '923009876543', 'active', false), gen_random_uuid());
  perform pg_temp.ok((select count(*) from public.counselling_history where event_type = 'company_deactivated') = 1, 'history: deactivation logged');
  perform pg_temp.fails(format($q$select public.counselling_appointment_create(%L, %L, 'evening', gen_random_uuid())$q$, co2, d + 9), 'inactive company cannot be scheduled', '22023');
  -- view-only user can read everything
  reset role; perform pg_temp.as_user(v);
  select count(*) into cnt from public.counselling_history; perform pg_temp.ok(cnt > 5, 'view-only user can read history');
  select count(*) into cnt from public.counselling_checkins; perform pg_temp.ok(cnt = 3, 'view-only user can read check-ins');
  perform pg_temp.fails($q$select public.counselling_reminder_prepare_at(now())$q$, 'client roles cannot call the clock-taking prepare function', '42501');
  reset role;
  -- anon reads nothing
  set local role anon;
  perform pg_temp.fails($q$select count(*) from public.counselling_companies$q$, 'anon has no access to companies', '42501');
  reset role;
end $t$;
rollback;
