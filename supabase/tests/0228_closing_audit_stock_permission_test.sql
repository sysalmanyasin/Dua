-- Tests for 0228_closing_audit_stock_permission: closing.view_audit_stock opens the audit codes and nothing else.
\set ON_ERROR_STOP on
begin;
create function pg_temp.as_user(uid uuid, lvl text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', lvl, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;
create function pg_temp.refused(sql text, code text, msg text) returns void language plpgsql as $$
declare h text; m text;
begin
  begin execute sql; exception when others then
    get stacked diagnostics h = pg_exception_hint, m = message_text;
    if h is distinct from code then raise exception 'FAIL (wrong code "%" for "%", wanted "%"): %', h, m, code, msg; end if;
    raise notice 'pass (refused as %): %', code, msg; return;
  end;
  raise exception 'FAIL (was allowed): %', msg;
end $$;
create function pg_temp.denied(sql text, msg text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if sqlstate <> '42501' then raise exception 'FAIL (wrong error % "%"): %', sqlstate, sqlerrm, msg; end if;
    raise notice 'pass (database refused): %', msg; return;
  end;
  raise exception 'FAIL (was allowed): %', msg;
end $$;

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000a1','a@t'), ('00000000-0000-0000-0000-0000000000b1','plain@t'),
 ('00000000-0000-0000-0000-0000000000b2','narrow@t'), ('00000000-0000-0000-0000-0000000000b3','none@t'), ('00000000-0000-0000-0000-0000000000b4','noentry@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1','owner','Test Owner');
insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-000000000001','S One'), ('10000000-0000-0000-0000-000000000002','S Two'),
 ('10000000-0000-0000-0000-000000000003','S Three'), ('10000000-0000-0000-0000-000000000004','S Four');
insert into public.profiles(user_id, staff_id, username, role_template) values
 ('00000000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-000000000001','plain','junior'),
 ('00000000-0000-0000-0000-0000000000b2','10000000-0000-0000-0000-000000000002','narrow','junior'),
 ('00000000-0000-0000-0000-0000000000b3','10000000-0000-0000-0000-000000000003','none','junior'),
 ('00000000-0000-0000-0000-0000000000b4','10000000-0000-0000-0000-000000000004','noentry','junior');
-- plain: the role preset (inventory.search). narrow: no inventory.search, only the new key. none: neither. noentry: the new key but cannot enter closings.
insert into public.user_permissions(user_id, perm_key, effect) values
 ('00000000-0000-0000-0000-0000000000b2','inventory.search','deny'), ('00000000-0000-0000-0000-0000000000b2','closing.view_audit_stock','grant'),
 ('00000000-0000-0000-0000-0000000000b3','inventory.search','deny'),
 ('00000000-0000-0000-0000-0000000000b4','closing.enter_own','deny'), ('00000000-0000-0000-0000-0000000000b4','closing.view_audit_stock','grant');

insert into public.inventory_products (code, name, qty, price) values ('894301', 'Item A', 5, 10), ('894303', 'Item C', -2, 30), ('555000', 'Not an audit code', 9, 99);
update public.closing_audit_items set active = false where code not in ('894301', '894302', '894303', '894304');

do $t$ declare p jsonb; before_digest text; begin
  perform pg_temp.ok(exists (select 1 from public.permissions where key = 'closing.view_audit_stock'), 'P1: the permission exists');
  perform pg_temp.ok(not exists (select 1 from public.role_permissions where perm_key = 'closing.view_audit_stock'), 'P1: no role has it by default');

  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
  p := public.closing_audit_preview();
  before_digest := p ->> 'digest';
  perform pg_temp.ok(jsonb_array_length(p -> 'items') = 2 and p -> 'items' -> 0 ->> 'code' = '894301' and (p -> 'items' -> 1 ->> 'qty')::numeric = -2
    and p -> 'not_found' = '["894302","894304"]'::jsonb, 'P2: a holder of inventory.search sees the same list as before');
  reset role;

  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
  p := public.closing_audit_preview();
  perform pg_temp.ok(p ->> 'digest' = before_digest and jsonb_array_length(p -> 'items') = 2, 'P3: the narrow permission sees exactly the same audit list (same digest)');
  perform pg_temp.ok(not (p::text like '%555000%') and not (p::text like '%price%'), 'P3: no other product and no price is in what it gets');
  perform pg_temp.ok(not public.has_perm('inventory.search'), 'P3: it does not hold inventory.search');
  reset role;

  -- what the narrow permission must NOT open
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
  perform pg_temp.denied($q$select * from public.inventory_search('item', 20, 0)$q$, 'P4: inventory_search is still closed to it');
  perform pg_temp.denied($q$select * from public.inventory_balances(array['555000'])$q$, 'P4: inventory_balances is still closed to it');
  perform pg_temp.denied($q$select * from public.inventory_latest_sync()$q$, 'P4: the product feed is still closed to it');
  perform pg_temp.denied($q$select * from public.inventory_changes_stock(0, 10)$q$, 'P4: the stock feed is still closed to it');
  perform pg_temp.ok((select count(*) from public.inventory_products) = 0, 'P4: it cannot read the product table');
  reset role;

  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000b3');
  perform pg_temp.refused($q$select public.closing_audit_preview()$q$, 'inventory_not_allowed', 'P5: neither permission: still refused');
  reset role;
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000b4');
  perform pg_temp.refused($q$select public.closing_audit_preview()$q$, 'not_allowed', 'P6: the new key does not let someone who cannot enter closings audit');
  reset role;
  set local role anon;
  perform pg_temp.denied($q$select public.closing_audit_preview()$q$, 'P7: anon is refused');
  reset role;
end $t$;

-- the narrow permission can complete the audit step of a real closing
do $t$ declare p jsonb; begin
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
  perform public.closing_start_opening('e0000000-0000-0000-0000-000000000001', current_date - 6, 'evening');
  perform public.closing_save_draft('e0000000-0000-0000-0000-000000000001', current_date - 6, 'evening', 'final', '{"sys_cash": 5000, "last_bill_no": 500, "till": [9,0,0,0,0,0,0,0]}');
  perform public.closing_submit('e0000000-0000-0000-0000-000000000001');
  reset role;
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
  perform public.closing_save_draft('a0000000-0000-0000-0000-000000000001', current_date - 5, 'night', 'shift', '{"sys_cash": 20000, "last_bill_no": 520, "till": [10,0,0,0,0,0,0,0]}');
  p := public.closing_audit_preview();
  perform public.closing_audit_verify('a0000000-0000-0000-0000-000000000001', p ->> 'digest');
  perform public.closing_submit('a0000000-0000-0000-0000-000000000001');
  perform pg_temp.ok((select status from public.closings where idempotency_key = 'a0000000-0000-0000-0000-000000000001') = 'submitted',
    'Q1: a closer with only the narrow permission can verify the audit and submit the closing');
  reset role;
end $t$;
rollback;
