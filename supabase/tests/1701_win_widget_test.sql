-- Tests for 1701_win_widget: pairing codes, the PC token, the three figures, revoking, and who may do what.
\set ON_ERROR_STOP on
begin;
create function pg_temp.as_user(uid uuid, lvl text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', lvl, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;
create function pg_temp.fails(stmt text, msg text) returns void language plpgsql as $$
begin
  begin execute stmt; exception when others then raise notice 'pass: % (%)', msg, sqlerrm; return; end;
  raise exception 'FAIL: % (it was allowed)', msg;
end $$;
create function pg_temp.hash(s text) returns text language sql as $$ select encode(sha256(convert_to(s, 'UTF8')), 'hex') $$;

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000a1','a@t'),('00000000-0000-0000-0000-0000000000b1','j@t'),('00000000-0000-0000-0000-0000000000c1','s@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1','owner','Test Owner');
insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-000000000001','Junior One'),('10000000-0000-0000-0000-000000000002','Senior Two');
insert into public.profiles(user_id, staff_id, username, role_template) values
  ('00000000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-000000000001','junior1','junior'),
  ('00000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-000000000002','senior1','senior');

do $t$ declare
  today date := (now() at time zone 'Asia/Karachi')::date; ms date := date_trunc('month', (now() at time zone 'Asia/Karachi'))::date;
  v jsonb; code text; plain text; token text; dev uuid;
begin
  -- invented figures: yesterday 1000 against 900 on the computer (diff 100, 10 customers), today 500, month target 20000,
  -- old monthly-only history 5000 (counts) and a month before April 2020 (does not count)
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
  perform public.sales_save_day(today - 1, '{"comp_sale":900,"customers":10}', '[{"method":"cash_sale","amount":1000}]', null, gen_random_uuid());
  perform public.sales_save_day(today, '{}', '[{"method":"cash_sale","amount":500}]', null, gen_random_uuid());
  perform public.sales_set_target(ms, 20000);
  reset role;
  insert into public.monthly_history(month, total) values (date '2021-03-01', 5000), (date '2019-12-01', 7777);

  -- ───── pairing: the owner makes a code ─────
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
  v := public.win_widget_pair_create('  Counter PC ');
  code := v ->> 'code'; dev := (v ->> 'device_id')::uuid;
  perform pg_temp.ok(code ~ '^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$', 'the code looks like XXXX-XXXX-XXXX');
  perform pg_temp.ok((v ->> 'expires_at')::timestamptz between now() + interval '14 minutes' and now() + interval '16 minutes', 'the code lasts 15 minutes');
  perform pg_temp.ok((public.win_widget_list() -> 0 ->> 'status') = 'waiting' and (public.win_widget_list() -> 0 ->> 'label') = 'Counter PC', 'the list shows a waiting PC with a trimmed name');
  perform pg_temp.fails($f$select public.win_widget_pair_create('')$f$, 'a name is required');
  perform pg_temp.fails($f$select public.win_widget_pair_create(repeat('x', 61))$f$, 'a name over 60 characters is refused');
  perform pg_temp.fails($f$select * from public.win_widget_devices$f$, 'nobody reads the table directly');
  reset role;
  plain := replace(code, '-', '');
  perform pg_temp.ok((select pair_code_hash from public.win_widget_devices where id = dev) = pg_temp.hash(plain), 'only the SHA-256 of the code is stored');
  perform pg_temp.ok((select count(*) from public.win_widget_devices where pair_code_hash = plain or token_hash = plain) = 0, 'the code itself is not stored');
  perform pg_temp.ok((select count(*) from public.activity_log where action = 'win.widget_pair_created') = 1, 'making a code is logged');

  -- ───── who may not ─────
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
  perform pg_temp.fails($f$select public.win_widget_pair_create('x')$f$, 'a junior cannot make a code');
  perform pg_temp.fails($f$select public.win_widget_list()$f$, 'a junior cannot list PCs');
  perform pg_temp.fails($f$select public.win_widget_revoke('00000000-0000-0000-0000-000000000000', 'sneaky')$f$, 'a junior cannot revoke');
  perform pg_temp.fails($f$select public.win_widget_redeem(repeat('0', 64))$f$, 'a signed-in person cannot redeem a code');
  perform pg_temp.fails($f$select public.win_widget_summary('00000000-0000-0000-0000-000000000000', repeat('0', 64))$f$, 'a signed-in person cannot read the summary');
  reset role;
  set local role anon;
  perform pg_temp.fails($f$select public.win_widget_pair_create('x')$f$, 'anon cannot make a code');
  perform pg_temp.fails($f$select public.win_widget_summary('00000000-0000-0000-0000-000000000000', repeat('0', 64))$f$, 'anon cannot read the summary');
  reset role;
  perform pg_temp.ok(has_function_privilege('service_role', 'public.win_widget_redeem(text)', 'execute')
                     and has_function_privilege('service_role', 'public.win_widget_summary(uuid,text)', 'execute')
                     and not has_function_privilege('authenticated', 'public.win_widget_redeem(text)', 'execute')
                     and not has_function_privilege('anon', 'public.win_widget_summary(uuid,text)', 'execute'), 'redeem and summary are service-role only');

  -- ───── the PC redeems the code ─────
  perform pg_temp.ok(public.win_widget_redeem(pg_temp.hash('000000000000')) is null, 'a wrong code gives nothing');
  perform pg_temp.ok(public.win_widget_redeem('not a hash') is null, 'a malformed value gives nothing');
  v := public.win_widget_redeem(pg_temp.hash(plain));
  token := v ->> 'token';
  perform pg_temp.ok(token ~ '^[0-9a-f]{64}$' and (v ->> 'device_id')::uuid = dev and v ->> 'label' = 'Counter PC', 'a good code returns the token once, with the device id and name');
  perform pg_temp.ok(public.win_widget_redeem(pg_temp.hash(plain)) is null, 'a code works only once');
  perform pg_temp.ok((select token_hash from public.win_widget_devices where id = dev) = pg_temp.hash(token)
                     and (select pair_code_hash from public.win_widget_devices where id = dev) is null, 'only the SHA-256 of the token is stored, and the code is gone');
  perform pg_temp.ok((select count(*) from public.win_widget_devices where token_hash = token) = 0, 'the token itself is not stored');

end $t$;

do $t$ declare
  today date := (now() at time zone 'Asia/Karachi')::date; ms date := date_trunc('month', (now() at time zone 'Asia/Karachi'))::date;
  v jsonb; plain text; token text; dev uuid; s jsonb; n int; expired jsonb;
begin
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
  v := public.win_widget_pair_create('Back office PC');
  plain := replace(v ->> 'code', '-', ''); dev := (v ->> 'device_id')::uuid;
  reset role;
  token := public.win_widget_redeem(pg_temp.hash(plain)) ->> 'token';

  perform set_config('request.jwt.claims', '', true);   -- nobody signed in (the claims of the last as_user call would otherwise stay)
  perform pg_temp.fails($f$select public.win_widget_pair_create('x')$f$, 'making a code needs a signed-in person');

  -- ───── the three figures ─────
  s := public.win_widget_summary(dev, pg_temp.hash(token));
  perform pg_temp.ok((s -> 'closing' ->> 'total')::numeric = 1000 and (s -> 'closing' ->> 'diff')::numeric = 100
                     and (s -> 'closing' ->> 'customers')::int = 10 and (s -> 'closing' ->> 'date')::date = today - 1, 'closing: yesterday, with its difference and customers (today is not closed)');
  perform pg_temp.ok((s -> 'month' ->> 'target')::numeric = 20000 and (s -> 'month' ->> 'month')::date = ms, 'month: the target is this month''s');
  perform pg_temp.ok((s -> 'month' ->> 'total')::numeric = (select sum(total) from public.daily_sales where business_date >= ms and business_date <= today), 'month: the total so far equals the daily sales of this month');
  perform pg_temp.ok((s -> 'lifetime' ->> 'total')::numeric = 6500, 'lifetime: monthly-only history counts from April 2020 (5000) plus the entered days (1500), not the 2019 month');
  perform pg_temp.ok(s ? 'as_of' and not (s ? 'token') and not (s::text like '%' || token || '%'), 'the answer names a time and never echoes the token');
  perform pg_temp.ok((select last_seen_at from public.win_widget_devices where id = dev) >= now() - interval '1 minute', 'a read records last-seen');
  perform pg_temp.ok(public.win_widget_summary(dev, pg_temp.hash(case when left(token, 1) = 'f' then '0' else 'f' end || substr(token, 2))) is null, 'a wrong token gives nothing');
  perform pg_temp.ok(public.win_widget_summary(gen_random_uuid(), pg_temp.hash(token)) is null, 'a wrong device id gives nothing');
  perform pg_temp.ok(public.win_widget_summary(dev, 'nope') is null, 'a malformed hash gives nothing');

  -- no target set: the figure is null, nothing else breaks
  delete from public.sales_targets;
  perform pg_temp.ok((public.win_widget_summary(dev, pg_temp.hash(token)) -> 'month' -> 'target') = 'null'::jsonb, 'no target for the month: null, not an error');

  -- ───── an expired code is dead ─────
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
  expired := public.win_widget_pair_create('Late PC');
  reset role;
  update public.win_widget_devices set pair_expires_at = now() - interval '1 minute' where id = (expired ->> 'device_id')::uuid;
  perform pg_temp.ok(public.win_widget_redeem(pg_temp.hash(replace(expired ->> 'code', '-', ''))) is null, 'a code older than 15 minutes gives nothing');
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
  perform pg_temp.ok((select e ->> 'status' from jsonb_array_elements(public.win_widget_list()) e where (e ->> 'id')::uuid = (expired ->> 'device_id')::uuid) = 'expired', 'the list shows it as expired');
  reset role;

  -- ───── the token follows the person's CURRENT rights ─────
  insert into public.user_permissions(user_id, perm_key, effect) values
    ('00000000-0000-0000-0000-0000000000c1', 'settings.manage', 'grant'), ('00000000-0000-0000-0000-0000000000c1', 'sales.view_history', 'grant');
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
  v := public.win_widget_pair_create('Senior PC');
  reset role;
  token := public.win_widget_redeem(pg_temp.hash(replace(v ->> 'code', '-', ''))) ->> 'token';
  dev := (v ->> 'device_id')::uuid;
  perform pg_temp.ok(public.win_widget_summary(dev, pg_temp.hash(token)) is not null, 'a person allowed both rights can pair and read');
  insert into public.user_permissions(user_id, perm_key, effect) values ('00000000-0000-0000-0000-0000000000c1', 'sales.view_history', 'deny')
    on conflict (user_id, perm_key) do update set effect = 'deny';
  perform pg_temp.ok(public.win_widget_summary(dev, pg_temp.hash(token)) is null, 'taking the sales right away stops the widget at once');
  update public.user_permissions set effect = 'grant' where user_id = '00000000-0000-0000-0000-0000000000c1' and perm_key = 'sales.view_history';
  perform pg_temp.ok(public.win_widget_summary(dev, pg_temp.hash(token)) is not null, 'giving it back restores it');
  update public.profiles set disabled_at = now() where user_id = '00000000-0000-0000-0000-0000000000c1';
  perform pg_temp.ok(public.win_widget_summary(dev, pg_temp.hash(token)) is null, 'switching the person off stops the widget at once');
  update public.profiles set disabled_at = null where user_id = '00000000-0000-0000-0000-0000000000c1';
  -- the code of a person who has lost the right no longer redeems
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
  v := public.win_widget_pair_create('Senior second PC');
  reset role;
  delete from public.user_permissions where user_id = '00000000-0000-0000-0000-0000000000c1' and perm_key = 'sales.view_history';
  perform pg_temp.ok(public.win_widget_redeem(pg_temp.hash(replace(v ->> 'code', '-', ''))) is null, 'a code made by someone who has since lost the right gives nothing');

  -- ───── revoke ─────
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
  perform pg_temp.fails(format($f$select public.win_widget_revoke(%L, 'x')$f$, dev), 'a reason is required to revoke');
  perform public.win_widget_revoke(dev, 'PC retired');
  perform pg_temp.fails(format($f$select public.win_widget_revoke(%L, 'again please')$f$, dev), 'revoking twice is refused');
  perform pg_temp.ok((select e ->> 'status' from jsonb_array_elements(public.win_widget_list()) e where (e ->> 'id')::uuid = dev) = 'revoked', 'the list shows it as revoked');
  reset role;
  perform pg_temp.ok(public.win_widget_summary(dev, pg_temp.hash(token)) is null, 'a revoked PC gets nothing, even with its old token');
  perform pg_temp.ok((select token_hash from public.win_widget_devices where id = dev) is null, 'revoking removes the token hash');
  perform pg_temp.ok((select count(*) from public.activity_log where action = 'win.widget_revoked' and reason = 'PC retired') = 1, 'revoking is logged with its reason');

  -- ───── at most 10 PCs ─────
  select count(*) into n from public.win_widget_devices where revoked_at is null and (token_hash is not null or pair_expires_at > now());
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
  for i in n + 1 .. 10 loop perform public.win_widget_pair_create('PC ' || i); end loop;
  perform pg_temp.fails($f$select public.win_widget_pair_create('one too many')$f$, 'the eleventh PC is refused until one is revoked');
  reset role;
end $t$;
rollback;
