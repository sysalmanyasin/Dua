-- Tests for 1808: the Credit Inbox files staff credit into a chosen salary month and the date stays. Invented people.
\set ON_ERROR_STOP on
begin;
create function pg_temp.as_user(uid uuid, lvl text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', lvl, 'role', 'authenticated')::text, true);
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

-- the stub: same signature and columns as closing_credit_feed (0206), same permission rule
create table public.fake_feed (
  line_id uuid primary key, business_date date, slot_kind text, slot_seq int, kind text, label text, amount numeric,
  closing_id uuid, revision int, submitted_at timestamptz, changed_after_first boolean, removed boolean, account_id uuid);
grant select on public.fake_feed to authenticated;
create or replace function public.closing_credit_feed(p_after timestamptz default null)
returns table (line_id uuid, business_date date, slot_kind text, slot_seq int, kind text, label text, amount numeric,
               closing_id uuid, revision int, submitted_at timestamptz, changed_after_first boolean, removed boolean, account_id uuid)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.has_perm('credit.view') then raise exception 'not allowed' using errcode = '42501', hint = 'not_allowed'; end if;
  return query select f.* from public.fake_feed f where p_after is null or f.submitted_at > p_after order by f.business_date, f.slot_seq;
end $$;

insert into auth.users(id, email) values
 ('00000000-0000-0000-0000-0000000000a1','a@t'), ('00000000-0000-0000-0000-0000000000b1','b@t'),
 ('00000000-0000-0000-0000-0000000000c1','c@t'), ('00000000-0000-0000-0000-0000000000d1','d@t'),
 ('00000000-0000-0000-0000-0000000000e1','e@t'), ('00000000-0000-0000-0000-0000000000f1','f@t'),
 ('00000000-0000-0000-0000-000000000091','g@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1','owner','Test Owner');
insert into public.staff(id, full_name) values
 ('10000000-0000-0000-0000-00000000000b','Test Junior B'), ('10000000-0000-0000-0000-00000000000c','Test Viewer C'),
 ('10000000-0000-0000-0000-00000000000d','Test Credit D'), ('10000000-0000-0000-0000-00000000000e','Test Ledger E'),
 ('10000000-0000-0000-0000-00000000000f','Test Nokey F'), ('10000000-0000-0000-0000-000000000091','Test Noview G'),
 ('10000000-0000-0000-0000-0000000000a2','Test Person One'), ('10000000-0000-0000-0000-0000000000a3','Test Person Two');
insert into public.profiles(user_id, staff_id, username, role_template) values
 ('00000000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-00000000000b','junior_b','junior'),
 ('00000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-00000000000c','viewer_c','junior'),
 ('00000000-0000-0000-0000-0000000000d1','10000000-0000-0000-0000-00000000000d','credit_d','junior'),
 ('00000000-0000-0000-0000-0000000000e1','10000000-0000-0000-0000-00000000000e','ledger_e','junior'),
 ('00000000-0000-0000-0000-0000000000f1','10000000-0000-0000-0000-00000000000f','nokey_f','junior'),
 ('00000000-0000-0000-0000-000000000091','10000000-0000-0000-0000-000000000091','noview_g','junior');
-- junior B holds every normal permission but no Manager / credit key
insert into public.user_permissions(user_id, perm_key, effect)
  select '00000000-0000-0000-0000-0000000000b1', key, 'grant' from public.permissions where key not like 'mgmt.%' and key not like 'credit.%';
insert into public.user_permissions(user_id, perm_key, effect) values
 -- C sees the inbox only
 ('00000000-0000-0000-0000-0000000000c1','mgmt.inbox_file','grant'), ('00000000-0000-0000-0000-0000000000c1','credit.view','grant'),
 -- D files into staff credit only
 ('00000000-0000-0000-0000-0000000000d1','mgmt.inbox_file','grant'), ('00000000-0000-0000-0000-0000000000d1','credit.view','grant'),
 ('00000000-0000-0000-0000-0000000000d1','mgmt.credit_manage','grant'),
 -- E files into ledgers only
 ('00000000-0000-0000-0000-0000000000e1','mgmt.inbox_file','grant'), ('00000000-0000-0000-0000-0000000000e1','credit.view','grant'),
 ('00000000-0000-0000-0000-0000000000e1','mgmt.ledgers','grant'),
 -- F has the target keys and credit.view but NOT mgmt.inbox_file
 ('00000000-0000-0000-0000-0000000000f1','credit.view','grant'), ('00000000-0000-0000-0000-0000000000f1','mgmt.credit_manage','grant'),
 ('00000000-0000-0000-0000-0000000000f1','mgmt.ledgers','grant'),
 -- G has the inbox key and the credit key but NOT credit.view (Closing's feed key)
 ('00000000-0000-0000-0000-000000000091','mgmt.inbox_file','grant'), ('00000000-0000-0000-0000-000000000091','mgmt.credit_manage','grant');

do $t$ declare
  today date := (now() at time zone 'Asia/Karachi')::date;
  cur date := date_trunc('month', (now() at time zone 'Asia/Karachi'))::date;
  prev date := (date_trunc('month', (now() at time zone 'Asia/Karachi')) - interval '1 month')::date;
  d uuid := '00000000-0000-0000-0000-0000000000d1'; a uuid := '00000000-0000-0000-0000-0000000000a1';
  p1 uuid := '10000000-0000-0000-0000-0000000000a2';
  l uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  r jsonb; ce record; m record;
begin
  for i in 1..4 loop
    insert into public.fake_feed values (l[i], today, 'day', i, 'free', 'Bill', 100 * i, gen_random_uuid(), 0, now(), false, false, null);
  end loop;

  perform pg_temp.as_user(d);
  perform pg_temp.ok((select is_open from public.mgmt_inbox_months() where month = prev), 'last month is open while its salary is not closed');
  r := public.mgmt_inbox_file(l[1], 'credit', p1, null, null, null, null, gen_random_uuid(), today, null, prev);
  reset role;
  select * into ce from public.mgmt_credit_entries where id = (r ->> 'entry_id')::uuid;
  perform pg_temp.ok(ce.entry_date = today and ce.salary_month = prev, 'the date stays and the chosen month is stored');
  perform pg_temp.ok(public.mgmt_advance_for(prev, p1) = 100, 'it counts in last month''s advance');
  perform pg_temp.ok(public.mgmt_credit_prev(cur, p1) = 100, 'it is carried into this month as previous balance');

  perform pg_temp.as_user(d);
  r := public.mgmt_inbox_file(l[2], 'credit', p1, null, null, null, null, gen_random_uuid());
  reset role;
  select * into ce from public.mgmt_credit_entries where id = (r ->> 'entry_id')::uuid;
  perform pg_temp.ok(ce.salary_month = cur, 'with no month given it is the current month');

  perform pg_temp.as_user(d);
  select * into m from public.mgmt_credit_month(prev) where staff_id = p1;
  perform pg_temp.ok(m.entries_total = 100 and m.net = 100, 'Staff Credit lists it under last month');
  perform pg_temp.fails(format('select public.mgmt_inbox_file(%L, ''credit'', %L, null, null, null, null, gen_random_uuid(), null, null, %L)', l[3], p1, (prev - interval '1 month')::date), 'two months back is refused', 'current or last month');

  perform pg_temp.as_user(a, 'aal2');
  r := public.mgmt_credit_reverse((select id from public.mgmt_credit_entries where salary_month = prev and reverses_id is null), 'wrong person', gen_random_uuid());
  reset role;
  perform pg_temp.ok(public.mgmt_advance_for(prev, p1) = 0, 'a reversal lands in the same month as its entry');

  insert into public.mgmt_sheets (month, kind, created_by, closed_at, closed_by) values (prev, 'salary', a, now(), a);
  perform pg_temp.as_user(d);
  perform pg_temp.ok(not (select is_open from public.mgmt_inbox_months() where month = prev), 'a closed salary month is shown as closed');
  perform pg_temp.fails(format('select public.mgmt_inbox_file(%L, ''credit'', %L, null, null, null, null, gen_random_uuid(), null, null, %L)', l[3], p1, prev), 'filing into a closed month is refused', 'salary is closed');
  reset role;
end $t$;
rollback;
