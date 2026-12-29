-- Tests for 1601: the owner push for a counselling reminder (company name, once per reminder, none for a checked-in company at 6 PM).
\set ON_ERROR_STOP on
begin;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;

do $t$ declare
  d date := public.counselling_today() + 10; co uuid; co2 uuid; a uuid; a2 uuid; r jsonb; ts timestamptz; n int; p jsonb;
  tz text := 'Asia/Karachi';
begin
  insert into public.counselling_companies(name, representative_name, whatsapp_number) values ('Push Test Pharma', 'Rep', '923001112233') returning id into co;
  insert into public.counselling_companies(name, representative_name, whatsapp_number) values ('Checked In Co', 'Rep', '923001112244') returning id into co2;
  insert into public.counselling_appointments(company_id, scheduled_date, scheduled_month, shift) values (co, d, date_trunc('month', d::timestamp)::date, 'evening') returning id into a;
  insert into public.counselling_checkins(appointment_id) values (a);
  insert into public.counselling_appointments(company_id, scheduled_date, scheduled_month, shift) values (co2, d, date_trunc('month', d::timestamp)::date, 'evening') returning id into a2;
  insert into public.counselling_checkins(appointment_id) values (a2);
  delete from public.notifications where kind = 'counselling.reminder_ready';

  ts := ((d - 1)::timestamp + interval '15 hours 59 minutes') at time zone tz;
  r := public.counselling_reminder_prepare_at(ts);
  select count(*) into n from public.notifications where kind = 'counselling.reminder_ready';
  perform pg_temp.ok(n = 0, 'no push before 4 PM the day before');

  ts := ((d - 1)::timestamp + interval '16 hours') at time zone tz;
  r := public.counselling_reminder_prepare_at(ts);
  select count(*) into n from public.notifications where kind = 'counselling.reminder_ready';
  perform pg_temp.ok(n = 2, 'a reminder push for each company at 4 PM the day before');
  select payload into p from public.notifications where kind = 'counselling.reminder_ready' and payload->>'name' = 'Push Test Pharma';
  perform pg_temp.ok(p->>'reminder' = 'prev_day_4pm' and p->>'date' = d::text, 'the push carries the company name, reminder kind and date');
  perform pg_temp.ok(not (p::text ~ '923001112233'), 'the push does not carry the phone number');

  r := public.counselling_reminder_prepare_at(ts + interval '30 minutes');
  select count(*) into n from public.notifications where kind = 'counselling.reminder_ready';
  perform pg_temp.ok(n = 2, 'a repeated run sends no second push');

  ts := (d::timestamp + interval '9 hours') at time zone tz;
  r := public.counselling_reminder_prepare_at(ts);
  select count(*) into n from public.notifications where kind = 'counselling.reminder_ready' and payload->>'reminder' = 'day_of_10am';
  perform pg_temp.ok(n = 0, 'no second company reminder on the day');

  -- one company checks in before 6 PM
  update public.counselling_checkins set status = 'checked_in', checked_in_at = now() where appointment_id = a2;
  update public.counselling_appointments set status = 'completed' where id = a2;
  ts := (d::timestamp + interval '18 hours') at time zone tz;
  r := public.counselling_reminder_prepare_at(ts);
  select count(*) into n from public.notifications where kind = 'counselling.checkin_due';
  perform pg_temp.ok(n = 1, 'at 6 PM only the company that has not checked in raises the staff alert');
  perform pg_temp.ok((select payload->>'name' from public.notifications where kind = 'counselling.checkin_due') = 'Push Test Pharma', 'and it is the right company');
  r := public.counselling_reminder_prepare_at(ts);
  select count(*) into n from public.notifications where kind = 'counselling.checkin_due';
  perform pg_temp.ok(n = 1, 'a repeated run raises no second staff alert');
  select count(*) into n from public.notifications where kind = 'counselling.reminder_ready';
  perform pg_temp.ok(n = 2, 'two owner reminder pushes in total (4 PM), none at 6 PM');
  perform pg_temp.ok(exists (select 1 from public.app_push_rules where kind_like = 'counselling.checkin_due' and perm_key = 'counter_counselling.manage' and enabled), 'staff with manage receive the staff alert by rule');
end $t$;
rollback;
