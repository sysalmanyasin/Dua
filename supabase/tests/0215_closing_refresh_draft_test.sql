-- Tests for 0215 / 0217 closing_refresh_draft (Audit 0): a draft re-reads what it carries forward from the previous closing. Same fixture as 0208.
-- Limits, found by mutation checks: (1) the draft already points at the right previous closing in this fixture, so the test does not prove the carry
-- is RE-applied after a newer closing appears; (2) the status check is doubled by a guard inside closing_apply_carry, so removing only the
-- first one does not change the outcome. Both would need a fixture where a newer closing is submitted after the draft was created.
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
create function pg_temp.fails(sql text, msg text, part text default null) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if part is not null and sqlerrm not like '%' || part || '%' and sqlstate <> part then raise exception 'FAIL (wrong error "%"): %', sqlerrm, msg; end if;
    raise notice 'pass (refused): %', msg; return;
  end;
  raise exception 'FAIL (was allowed): %', msg;
end $$;
create temp table memo (k text primary key, v text);
grant all on memo to public;

insert into auth.users(id, email) values
 ('00000000-0000-0000-0000-0000000000a1','a@t'), ('00000000-0000-0000-0000-0000000000b1','j@t'), ('00000000-0000-0000-0000-0000000000b3','v@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1','owner','Test Owner');
insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-000000000001','J One'), ('10000000-0000-0000-0000-000000000003','J Three');
insert into public.profiles(user_id, staff_id, username, role_template) values
 ('00000000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-000000000001','junior1','junior'),
 ('00000000-0000-0000-0000-0000000000b3','10000000-0000-0000-0000-000000000003','viewer','junior');
insert into public.user_permissions(user_id, perm_key, effect) values ('00000000-0000-0000-0000-0000000000b3','closing.view_all','grant');

do $t$ begin
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
  perform public.settings_set('closing.require_inventory_audit', 'false', 'test rollout');
  perform public.closing_start_opening('e0000000-0000-0000-0000-000000000001', current_date - 6, 'evening');
  perform public.closing_save_draft('e0000000-0000-0000-0000-000000000001', current_date - 6, 'evening', 'final', '{"till": [9,0,0,0,0,0,0,0], "last_bill_no": 500}');
  perform public.closing_submit('e0000000-0000-0000-0000-000000000001');
  reset role;
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
  perform public.closing_save_draft('a0000000-0000-0000-0000-000000000001', current_date - 5, 'night', 'shift',
    '{"sys_cash": 10000, "last_bill_no": 520, "till": [10,0,0,0,0,0,0,0], "vault": [0,1,0,0,0,0,0,0],
      "hs": [{"label": "HS A", "amount": 100}, {"label": "HS struck", "amount": 5, "deleted": true}],
      "deposits": [{"label": "Bank", "amount": 2000}],
      "mediq": [{"bill_no": "B1", "collected": 300, "pharmacy_bill": 250}],
      "credit": {"free": [{"label": "Ali", "amount": 400}]}, "misc": [{"label": "Courier", "amount": 500}]}');
  perform public.closing_submit('a0000000-0000-0000-0000-000000000001');
  perform public.closing_save_draft('a0000000-0000-0000-0000-000000000003', current_date - 5, 'morning', 'shift', '{"hs": [{"label": "Draft only", "amount": 9}]}');
  reset role;
end $t$;

do $t$ declare
  o uuid := '00000000-0000-0000-0000-0000000000a1'; j uuid := '00000000-0000-0000-0000-0000000000b1'; v uuid := '00000000-0000-0000-0000-0000000000b3';
  nid uuid := 'a0000000-0000-0000-0000-000000000001'; did uuid := 'a0000000-0000-0000-0000-000000000003';
  night uuid; draft uuid; r jsonb; r2 jsonb; slot uuid; prev uuid; n1 int; n2 int; probe text;
begin
  select id into night from public.closings where idempotency_key = nid; select id, slot_id into draft, slot from public.closings where idempotency_key = did;
  prev := public.closing_previous(slot);
  perform pg_temp.ok(night is not null and draft is not null, 'fixture: a submitted shift and a draft exist');

  perform pg_temp.as_user(j);
  r := public.closing_refresh_draft(draft);
  perform pg_temp.ok((r ->> 'refreshed')::boolean and (r ->> 'closing_id')::uuid = draft, 'the draft''s own entrant can refresh it');
  perform pg_temp.ok((r ->> 'source_closing_id')::uuid is not distinct from prev, 'it reports the closing the draft now carries forward from (the previous submitted one for the slot)');
  reset role;
  perform pg_temp.ok((select source_closing_id from public.closings where id = draft) is not distinct from prev, 'and the draft row points at that closing');
  select count(*) into n1 from public.closing_misc_rows where closing_id = draft and deleted_at is null;

  perform pg_temp.as_user(j);
  r2 := public.closing_refresh_draft(draft);
  reset role;
  select count(*) into n2 from public.closing_misc_rows where closing_id = draft and deleted_at is null;
  perform pg_temp.ok(n1 = n2 and r2 = r, 'refreshing again changes nothing (same answer, same carried rows, no duplicates)');
  perform pg_temp.ok(not exists (select 1 from public.closing_misc_rows m where m.closing_id = draft and m.deleted_at is null and m.charge_id is not null
      group by m.charge_id having count(*) > 1), 'no charge is carried twice');

  -- refusals
  perform pg_temp.as_user(j);
  perform pg_temp.fails(format('select public.closing_refresh_draft(%L)', night), 'a submitted closing cannot be refreshed', '55000');
  perform pg_temp.fails(format('select public.closing_refresh_draft(%L)', gen_random_uuid()), 'an unknown closing is refused as not allowed, not as not found', '42501');
  reset role;
  -- drafts are shared (migration 0217): another person who may enter closings can refresh it too
  perform pg_temp.as_user(v);
  perform pg_temp.ok((public.closing_refresh_draft(draft) ->> 'refreshed')::boolean, 'a second person with closing.enter_own may refresh a shared draft');
  reset role;
  -- but not someone whose entry right is taken away, even with view_all
  insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000b9','x@t');
  insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-000000000009','No Entry');
  insert into public.profiles(user_id, staff_id, username, role_template) values ('00000000-0000-0000-0000-0000000000b9','10000000-0000-0000-0000-000000000009','noentry','junior');
  insert into public.user_permissions(user_id, perm_key, effect) values ('00000000-0000-0000-0000-0000000000b9','closing.enter_own','deny'), ('00000000-0000-0000-0000-0000000000b9','closing.view_all','grant');
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000b9');
  perform pg_temp.fails(format('select public.closing_refresh_draft(%L)', draft), 'a person with the entry right denied cannot refresh a draft, even with view_all', '42501');
  reset role;
  perform pg_temp.ok(has_function_privilege('authenticated', 'public.closing_refresh_draft(uuid)', 'execute') and not has_function_privilege('anon', 'public.closing_refresh_draft(uuid)', 'execute'), 'signed-in people may call it; the visitor role may not');
  perform pg_temp.ok((select prosecdef and proconfig::text like '%search_path=public%' from pg_proc where proname = 'closing_refresh_draft'), 'SECURITY DEFINER with a pinned search_path');
  perform pg_temp.ok((select status from public.closings where id = night) = 'submitted', 'the submitted closing was not touched by any refresh');
end $t$;
rollback;
