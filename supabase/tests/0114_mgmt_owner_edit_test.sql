-- Tests for 0114_mgmt_owner_edit. All people and figures here are invented.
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
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000a1','a@t'), ('00000000-0000-0000-0000-0000000000c1','c@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1','owner','Test Owner');
insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-00000000000c','Test Ledger C');
insert into public.profiles(user_id, staff_id, username, role_template) values
 ('00000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-00000000000c','ledger_c','junior');
insert into public.user_permissions(user_id, perm_key, effect) values
 ('00000000-0000-0000-0000-0000000000c1','mgmt.ledgers','grant'), ('00000000-0000-0000-0000-0000000000c1','mgmt.credit_manage','grant');

do $t$ declare
  today date := (now() at time zone 'Asia/Karachi')::date;
  a uuid := '00000000-0000-0000-0000-0000000000a1'; c uuid := '00000000-0000-0000-0000-0000000000c1';
  l uuid; bill uuid; cash uuid; e1 uuid; e2 uuid; cr uuid; n int; bal numeric; edit text;
begin
  select id into l from public.mgmt_ledgers where code = 'expense';
  select id into bill from public.mgmt_ledger_categories where ledger_id = l and name = 'Bill';
  select id into cash from public.mgmt_ledger_categories where ledger_id = l and direction = -1;
  perform pg_temp.as_user(a, 'aal2');
  e1 := (public.mgmt_ledger_add(l, bill, today - 1, null, 'one', 100, gen_random_uuid()) ->> 'id')::uuid;
  e2 := (public.mgmt_ledger_add(l, bill, today, null, 'two', 50, gen_random_uuid()) ->> 'id')::uuid;
  perform public.mgmt_ledger_edit(e1, cash, today - 1, null, 'fixed', 30, gen_random_uuid());
  select balance_after into bal from public.mgmt_ledger_view(l) where entry_id = e2;
  perform pg_temp.ok(bal = 20, 'later balances follow the edit and the new category''s direction');
  select count(*) into n from public.mgmt_ledger_view(l);
  perform pg_temp.ok(n = 2, 'the edit adds no row');
  reset role;
  select count(*) into n from public.activity_log where action = 'mgmt.ledger_edited' and entity_id = e1::text
    and (old_value ->> 'amount')::numeric = 100 and (new_value ->> 'amount')::numeric = 30 and user_id = a;
  perform pg_temp.ok(n = 1, 'old value, new value and who are recorded');
  perform pg_temp.fails(format('update public.mgmt_ledger_entries set amount = 1 where id = %L', e1), 'a direct update is still refused');
  perform pg_temp.fails(format('delete from public.mgmt_ledger_entries where id = %L', e1), 'a delete is still refused');
  perform set_config('mgmt.owner_edit', 'on', true);
  perform pg_temp.fails(format('update public.mgmt_ledger_entries set source = ''closing_inbox'' where id = %L', e1), 'identity columns stay fixed');
  perform pg_temp.fails(format('delete from public.mgmt_ledger_entries where id = %L', e1), 'a delete is refused even with the flag');
  perform set_config('mgmt.owner_edit', 'off', true);

  edit := format('select public.mgmt_ledger_edit(%L, %L, %L, null, ''x'', 1, gen_random_uuid())', e2, bill, today);
  perform pg_temp.as_user(c);
  perform pg_temp.fails(edit, 'a person with the ledger permission cannot edit', '42501');
  perform pg_temp.as_user(a, 'aal1');
  perform pg_temp.fails(edit, 'the owner without the second factor cannot edit', '42501');
  perform pg_temp.as_user(a, 'aal2');
  perform pg_temp.fails(format('select public.mgmt_ledger_edit(%L, %L, %L, null, ''x'', 0, gen_random_uuid())', e2, bill, today), 'zero amount', 'above zero');
  perform pg_temp.fails(format('select public.mgmt_ledger_edit(%L, %L, %L, null, ''x'', 1, gen_random_uuid())', e2, bill, today + 1), 'future date', 'future');
  perform public.mgmt_ledger_reverse(e2, 'test reason', gen_random_uuid());
  perform pg_temp.fails(edit, 'a reversed entry cannot be edited', 'reversed');

  cr := (public.mgmt_credit_add('10000000-0000-0000-0000-00000000000c', today, 'adv', 500, gen_random_uuid()) ->> 'id')::uuid;
  perform public.mgmt_credit_edit(cr, today, 'repaid', -200, gen_random_uuid());
  select net into bal from public.mgmt_credit_month(date_trunc('month', today)::date) where staff_id = '10000000-0000-0000-0000-00000000000c';
  perform pg_temp.ok(bal = -200, 'the credit month follows the edit');
  perform pg_temp.as_user(c);
  perform pg_temp.fails(format('select public.mgmt_credit_edit(%L, %L, ''x'', 1, gen_random_uuid())', cr, today), 'only the owner edits credit', '42501');
  reset role;
  select count(*) into n from public.activity_log where action = 'mgmt.credit_edited' and entity_id = cr::text;
  perform pg_temp.ok(n = 1, 'the credit edit is recorded');
end $t$;
rollback;
