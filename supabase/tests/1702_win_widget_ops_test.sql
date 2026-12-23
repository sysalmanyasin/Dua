-- Tests for 1702_win_widget_ops: the closing figures and the month forecast added to the widget answer.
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

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000a1','a@t'),('00000000-0000-0000-0000-0000000000b1','j@t'),('00000000-0000-0000-0000-0000000000c1','s@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1','owner','Test Owner');
insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-000000000001','Junior One'),('10000000-0000-0000-0000-000000000002','Senior Two');
insert into public.profiles(user_id, staff_id, username, role_template) values
  ('00000000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-000000000001','junior1','junior'),
  ('00000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-000000000002','senior1','senior');

do $t$ declare
  today date := (now() at time zone 'Asia/Karachi')::date; ms date := date_trunc('month', (now() at time zone 'Asia/Karachi'))::date;
  dim int := extract(day from (ms + interval '1 month - 1 day'))::int;
  v jsonb; code text; token text; dev uuid; s jsonb; mtd numeric; el int;
begin
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
  perform public.sales_save_day(today, '{}', '[{"method":"cash_sale","amount":600}]', null, gen_random_uuid());
  perform public.sales_set_target(ms, 20000);
  v := public.win_widget_pair_create('Counter PC');
  code := v ->> 'code'; dev := (v ->> 'device_id')::uuid;
  reset role;
  token := public.win_widget_redeem(pg_temp.hash(replace(code, '-', ''))) ->> 'token';
  s := public.win_widget_summary(dev, pg_temp.hash(token));

  -- no closing submitted yet
  perform pg_temp.ok(s -> 'closing_ops' = 'null'::jsonb, 'no closing yet: closing_ops is null');
  select coalesce(sum(total), 0), max(extract(day from business_date))::int into mtd, el
    from public.daily_sales where business_date >= ms and business_date <= today and total > 0;
  perform pg_temp.ok((s -> 'month' ->> 'days_in_month')::int = dim and (s -> 'month' ->> 'elapsed')::int = el, 'days in month and elapsed days match');
  perform pg_temp.ok(abs((s -> 'month' ->> 'forecast')::numeric - mtd / el * dim) < 0.01, 'forecast = daily average x days in month');
  perform pg_temp.ok((s -> 'month' ->> 'left_days')::int = dim - el, 'left days = days in month - elapsed');
  if dim - el > 0 then
    perform pg_temp.ok(abs((s -> 'month' ->> 'need_per_day')::numeric - greatest(0, (20000 - mtd) / (dim - el))) < 0.01, 'need per day = (target - so far) / days left');
  else
    perform pg_temp.ok((s -> 'month' -> 'need_per_day') = 'null'::jsonb, 'no days left: need per day is null');
  end if;
  perform pg_temp.ok(s ? 'closing' and s ? 'lifetime', 'the 1701 figures are still there');

  -- a submitted Final closing
  insert into public.closing_slots (id, business_date, kind, seq) values ('20000000-0000-0000-0000-0000000000a1', today, 'morning', 20);
  insert into public.closings (id, slot_id, mode, entered_by, idempotency_key, book_bill_1, book_bill_2, ret_manual_1, status, submitted_at) values
    ('30000000-0000-0000-0000-0000000000a1', '20000000-0000-0000-0000-0000000000a1', 'final', '00000000-0000-0000-0000-0000000000b1', gen_random_uuid(), 100, 20, 10, 'submitted', now());
  insert into public.closing_results (closing_id, till_float, per_customer_charge, customers_charge, hs_total, strips_a, total_returns, mediq_extra,
    shift_sale, customers, net_sale, cc_curr, cc_total, till_c, vault_d, debt_e, deposits_f, misc_g, grand, liquid, prev_cash, net_cash,
    shift_variance, final_net_sale, final_net_cash)
  values ('30000000-0000-0000-0000-0000000000a1', 0, 0, 0, 0, 0, 0, 5, 0, 0, 0, 300, 800, 0, 0, 0, 1000, 0, 0, 0, 0, 0, 0, 0, 0);
  s := public.win_widget_summary(dev, pg_temp.hash(token));
  perform pg_temp.ok((s -> 'closing_ops' ->> 'carried_cc')::numeric = 500 and (s -> 'closing_ops' ->> 'deposits')::numeric = 1000
                     and (s -> 'closing_ops' ->> 'book_bills')::numeric = 120 and (s -> 'closing_ops' ->> 'manual_returns')::numeric = 10,
                     'closing_ops carries Carried CC, Total Deposits, Book Bills and Manual Returns');
  perform pg_temp.ok(not (s -> 'closing_ops' ? 'mediq_collected'), 'MEDIQ is not sent');
  perform pg_temp.ok(s -> 'closing_ops' ->> 'mode' = 'final' and s -> 'closing_ops' ->> 'kind' = 'morning', 'the closing says which one it is');

  -- a PC that belongs to someone with the sales right but not ops.view: no closing figures, sales figures stay
  insert into public.user_permissions(user_id, perm_key, effect) values ('00000000-0000-0000-0000-0000000000c1', 'sales.view_history', 'grant');
  perform pg_temp.ok(not public.app_user_has('00000000-0000-0000-0000-0000000000c1', 'ops.view'), 'the second person does not hold ops.view');
  update public.win_widget_devices set user_id = '00000000-0000-0000-0000-0000000000c1' where id = dev;
  s := public.win_widget_summary(dev, pg_temp.hash(token));
  perform pg_temp.ok(s -> 'closing_ops' = 'null'::jsonb and (s -> 'lifetime' ->> 'total') is not null, 'without ops.view: no closing figures, sales figures stay');
end $t$;
rollback;
