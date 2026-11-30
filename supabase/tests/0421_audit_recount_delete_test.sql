-- Tests for 0421_audit_recount_and_delete: recount chosen differences with one person, and delete a round completely.
-- Invented people and products only.
begin;
create function pg_temp.as_user(uid uuid, lvl text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', lvl, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;
create function pg_temp.refused(sql text, want text, msg text) returns void language plpgsql as $$
declare h text;
begin
  begin execute sql; exception when others then
    get stacked diagnostics h = pg_exception_hint;
    if h is distinct from want then raise exception 'FAIL (code "%", wanted "%", message "%"): %', h, want, sqlerrm, msg; end if;
    raise notice 'pass (refused with %): %', want, msg; return;
  end;
  raise exception 'FAIL (was allowed): %', msg;
end $$;
create function pg_temp.fails(sql text, msg text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then raise notice 'pass (refused): %', msg; return; end;
  raise exception 'FAIL (was allowed): %', msg;
end $$;

insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000a1', 'owner@t'), ('00000000-0000-0000-0000-0000000000d1', 'dep1@t'),
 ('00000000-0000-0000-0000-0000000000c1', 'c1@t'), ('00000000-0000-0000-0000-0000000000c2', 'c2@t'),
 ('00000000-0000-0000-0000-0000000000c3', 'c3@t'), ('00000000-0000-0000-0000-0000000000c4', 'c4@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1', 'owner', 'Test Owner');
insert into public.staff (id, full_name) values
 ('10000000-0000-0000-0000-0000000000d1', 'Dep One'), ('10000000-0000-0000-0000-0000000000c1', 'Count One'),
 ('10000000-0000-0000-0000-0000000000c2', 'Count Two'), ('10000000-0000-0000-0000-0000000000c3', 'Count Three'),
 ('10000000-0000-0000-0000-0000000000c4', 'Cannot Count');
insert into public.profiles (user_id, staff_id, username, role_template) values
 ('00000000-0000-0000-0000-0000000000d1', '10000000-0000-0000-0000-0000000000d1', 'dep1', 'senior'),
 ('00000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-0000000000c1', 'count1', 'junior'),
 ('00000000-0000-0000-0000-0000000000c2', '10000000-0000-0000-0000-0000000000c2', 'count2', 'junior'),
 ('00000000-0000-0000-0000-0000000000c3', '10000000-0000-0000-0000-0000000000c3', 'count3', 'junior'),
 ('00000000-0000-0000-0000-0000000000c4', '10000000-0000-0000-0000-0000000000c4', 'count4', 'junior');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select public.set_user_permission(u, p, 'grant', 'test')
  from (values ('00000000-0000-0000-0000-0000000000c1'::uuid), ('00000000-0000-0000-0000-0000000000c2'), ('00000000-0000-0000-0000-0000000000c3')) c (u),
       (values ('audit.count'), ('audit.individual')) k (p);
select public.set_user_permission('00000000-0000-0000-0000-0000000000c4', 'audit.count', 'deny', 'test'); -- the junior preset counts; this person is denied
select public.set_user_permission('00000000-0000-0000-0000-0000000000d1', p, 'grant', 'test')
  from (values ('audit.assign'), ('audit.compile'), ('audit.manage')) k (p);
reset role;

create or replace function public.inventory_products_for_scope(p_scope jsonb)
returns table (code text, name text, company text, qty numeric, price numeric) language sql as $$
  select v.code, v.name, v.company, v.qty, v.price from (values
    ('A1', 'Alpha one', 'Acme', 10::numeric, 100.50::numeric), ('A2', 'Alpha two', 'Acme', 5::numeric, 20::numeric),
    ('B1', 'Beta one', 'Beta', 8::numeric, 55::numeric), ('C1', 'Cura one', 'Cura', 40::numeric, 3::numeric)
  ) v (code, name, company, qty, price) where (p_scope -> 'codes') ? v.code $$;
create temp table ids (k text primary key, v uuid);
create temp table arr (k text primary key, v uuid[]);
create temp table res (k text primary key, j jsonb);
grant all on ids, arr, res to authenticated;

-- ── setup: r1 (1), r2 (2), r3 (3) compiled; r4 (4) open with c3 ──
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
insert into ids select 'r1', (public.audit_individual_start('82000000-0000-0000-0000-000000000001', array['A1', 'B1']) ->> 'round_id')::uuid;
insert into ids select 'a1', (select assignment_id from public.audit_my_assignments() where round_id = (select v from ids where k = 'r1'));
insert into ids select 'i1a', (select round_item_id from public.audit_my_items((select v from ids where k = 'a1')) where code = 'A1');
select public.audit_count_batch((select v from ids where k = 'a1'),
  jsonb_build_array(jsonb_build_object('event_id', gen_random_uuid(), 'item', (select v from ids where k = 'i1a'), 'qty', 9)));
select public.audit_submit((select v from ids where k = 'a1'), null);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
insert into ids select 'r2', (public.audit_individual_start('82000000-0000-0000-0000-000000000002', array['A1']) ->> 'round_id')::uuid;
insert into ids select 'a2', (select assignment_id from public.audit_my_assignments() where round_id = (select v from ids where k = 'r2'));
insert into ids select 'i2a', (select round_item_id from public.audit_my_items((select v from ids where k = 'a2')) where code = 'A1');
select public.audit_count_batch((select v from ids where k = 'a2'),
  jsonb_build_array(jsonb_build_object('event_id', gen_random_uuid(), 'item', (select v from ids where k = 'i2a'), 'qty', 7)));
select public.audit_submit((select v from ids where k = 'a2'), null);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
insert into ids select 'r3', (public.audit_individual_start('82000000-0000-0000-0000-000000000003', array['C1']) ->> 'round_id')::uuid;
insert into ids select 'a3', (select assignment_id from public.audit_my_assignments() where round_id = (select v from ids where k = 'r3'));
select public.audit_submit((select v from ids where k = 'a3'), null);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3');
insert into ids select 'r4', (public.audit_individual_start('82000000-0000-0000-0000-000000000004', array['B1']) ->> 'round_id')::uuid;
insert into ids select 'a4', (select assignment_id from public.audit_my_assignments() where round_id = (select v from ids where k = 'r4'));
insert into ids select 'i4b', (select round_item_id from public.audit_my_items((select v from ids where k = 'a4')) where code = 'B1');
select public.audit_count_batch((select v from ids where k = 'a4'),
  jsonb_build_array(jsonb_build_object('event_id', gen_random_uuid(), 'item', (select v from ids where k = 'i4b'), 'qty', 5)));
reset role;
select pg_temp.ok((select array_agg(round_number order by round_number) from public.audit_rounds) = array[1, 2, 3, 4], 'set-up: rounds 1 to 4');
insert into arr select 'r1diff', array_agg(cr.round_item_id) from public.audit_compiled_rows cr
  where cr.compilation_id = (select id from public.audit_compilations where round_id = (select v from ids where k = 'r1') order by revision desc limit 1)
    and cr.variance <> 0;
select pg_temp.ok(cardinality((select v from arr where k = 'r1diff')) = 2, 'set-up: round 1 has two differences (A1 short 1, B1 not counted)');
insert into arr select 'r1a1', array[(select v from ids where k = 'i1a')];

-- ───────── recount ─────────
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.refused(format($q$select public.audit_round_recount(gen_random_uuid(), %L, %L, %L)$q$, (select v from ids where k = 'r1'),
  (select v from arr where k = 'r1diff'), '00000000-0000-0000-0000-0000000000c2'), 'not_allowed', 'a counter cannot give a recount');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.refused(format($q$select public.audit_round_recount(null, %L, %L, %L)$q$, (select v from ids where k = 'r1'),
  (select v from arr where k = 'r1diff'), '00000000-0000-0000-0000-0000000000c2'), 'key_required', 'a recount needs a key');
select pg_temp.refused(format($q$select public.audit_round_recount(gen_random_uuid(), %L, '{}', %L)$q$, (select v from ids where k = 'r1'),
  '00000000-0000-0000-0000-0000000000c2'), 'invalid_items', 'no items chosen is refused');
select pg_temp.refused(format($q$select public.audit_round_recount(gen_random_uuid(), %L, %L, %L)$q$, (select v from ids where k = 'r1'),
  (select v from arr where k = 'r1diff'), '00000000-0000-0000-0000-0000000000c4'), 'auditor_unavailable', 'a person who may not count cannot be given one');
select pg_temp.refused(format($q$select public.audit_round_recount(gen_random_uuid(), %L, %L, %L)$q$, (select v from ids where k = 'r1'),
  (select v from arr where k = 'r1diff'), '00000000-0000-0000-0000-0000000000c3'), 'assignee_busy', 'a person with an Individual Audit open is busy');
select pg_temp.refused(format($q$select public.audit_round_recount(gen_random_uuid(), %L, %L, %L)$q$, (select v from ids where k = 'r1'),
  array[(select v from ids where k = 'i2a')], '00000000-0000-0000-0000-0000000000c2'), 'item_not_in_round', 'an item of another round is refused');
select pg_temp.refused(format($q$select public.audit_round_recount(gen_random_uuid(), %L, %L, %L)$q$, (select v from ids where k = 'r4'),
  array[(select v from ids where k = 'i4b')], '00000000-0000-0000-0000-0000000000c2'), 'round_not_compiled', 'only a compiled round can be recounted');
insert into res select 'rc1', public.audit_round_recount('82000000-0000-0000-0000-0000000000f1', (select v from ids where k = 'r1'),
  (select v from arr where k = 'r1diff'), '00000000-0000-0000-0000-0000000000c2');
insert into res select 'rc1again', public.audit_round_recount('82000000-0000-0000-0000-0000000000f1', (select v from ids where k = 'r1'),
  (select v from arr where k = 'r1diff'), '00000000-0000-0000-0000-0000000000c2');
reset role;

select pg_temp.ok((select j ->> 'round_suffix' from res where k = 'rc1') = 'A' and (select (j ->> 'round_number')::int from res where k = 'rc1') = 1, 'the recount is round 1A');
select pg_temp.ok((select (j ->> 'items')::int from res where k = 'rc1') = 2, 'it holds the two chosen items');
select pg_temp.ok((select (j ->> 'replay')::boolean from res where k = 'rc1again'), 'the same key again is a replay');
select pg_temp.ok((select count(*) from public.audit_rounds where round_number = 1) = 2, 'and made no second round');
select pg_temp.ok((select state from public.audit_rounds where id = (select (j ->> 'round_id')::uuid from res where k = 'rc1')) = 'counting', 'the recount is open for counting');
select pg_temp.ok((select next_mode from public.audit_rounds where id = (select (j ->> 'round_id')::uuid from res where k = 'rc1')) = 'selected', 'its mode is selected');
select pg_temp.ok((select base_round_id from public.audit_rounds where id = (select (j ->> 'round_id')::uuid from res where k = 'rc1')) = (select v from ids where k = 'r1'), 'it follows round 1');
select pg_temp.ok((select prev_variance from public.audit_round_items where round_id = (select (j ->> 'round_id')::uuid from res where k = 'rc1') and code = 'A1') = -1
  and (select prev_counted from public.audit_round_items where round_id = (select (j ->> 'round_id')::uuid from res where k = 'rc1') and code = 'A1') = 9, 'the earlier count and difference are carried');
select pg_temp.ok((select prev_variance from public.audit_round_items where round_id = (select (j ->> 'round_id')::uuid from res where k = 'rc1') and code = 'B1') is null, 'an item that was not counted carries no earlier difference');
select pg_temp.ok(exists (select 1 from public.audit_assignments a where a.round_id = (select (j ->> 'round_id')::uuid from res where k = 'rc1')
  and a.auditor_id = '00000000-0000-0000-0000-0000000000c2' and a.method = 'individual-self-pick' and a.template_name = 'Recount of round 1'), 'it is given to the chosen person, named as a recount');
select pg_temp.ok(exists (select 1 from public.ntf_messages where user_id = '00000000-0000-0000-0000-0000000000c2' and kind = 'audit.recount'), 'the person is told');
select pg_temp.ok(exists (select 1 from public.activity_log where action = 'audit.round_recount'), 'the recount is logged');

-- the person has one open Individual round at a time: the recount is it
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.refused($q$select public.audit_individual_start('82000000-0000-0000-0000-0000000000f9', array['A1'])$q$, 'self_pick_open',
  'they cannot start their own while the recount is open');
insert into ids select 'a1a', (select assignment_id from public.audit_my_assignments() where round_id = (select (j ->> 'round_id')::uuid from res where k = 'rc1'));
insert into ids select 'ra1', (select round_item_id from public.audit_my_items((select v from ids where k = 'a1a')) where code = 'A1');
insert into ids select 'rb1', (select round_item_id from public.audit_my_items((select v from ids where k = 'a1a')) where code = 'B1');
select public.audit_count_batch((select v from ids where k = 'a1a'), jsonb_build_array(
  jsonb_build_object('event_id', gen_random_uuid(), 'item', (select v from ids where k = 'ra1'), 'qty', 10),
  jsonb_build_object('event_id', gen_random_uuid(), 'item', (select v from ids where k = 'rb1'), 'qty', 8)));
select public.audit_submit((select v from ids where k = 'a1a'), null);
reset role;
select pg_temp.ok((select state from public.audit_rounds where id = (select (j ->> 'round_id')::uuid from res where k = 'rc1')) = 'compiled', 'the recount compiles itself on submit');
select pg_temp.ok((select variance_count from public.audit_compilations where round_id = (select (j ->> 'round_id')::uuid from res where k = 'rc1')) = 0, 'and the recount found no difference');

-- a second recount of the same round takes the next letter
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
insert into res select 'rc2', public.audit_round_recount('82000000-0000-0000-0000-0000000000f2', (select v from ids where k = 'r1'),
  (select v from arr where k = 'r1a1'), '00000000-0000-0000-0000-0000000000c2');
reset role;
select pg_temp.ok((select j ->> 'round_suffix' from res where k = 'rc2') = 'B', 'the second recount of round 1 is 1B');

-- ───────── delete ─────────
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.refused(format($q$select public.audit_round_delete(%L, 'cleanup')$q$, (select v from ids where k = 'r1')), 'not_allowed', 'a counter cannot delete a round');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.refused(format($q$select public.audit_round_delete(%L, 'cleanup')$q$, (select v from ids where k = 'r1')), 'not_allowed', 'a manager who is not the owner cannot delete a round');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select pg_temp.refused(format($q$select public.audit_round_delete(%L, 'x')$q$, (select v from ids where k = 'r1')), 'reason_required', 'a reason is required');
select pg_temp.refused(format($q$select public.audit_round_delete(%L, 'wrong round')$q$, (select v from ids where k = 'r1')), 'round_has_followups',
  'a round with follow-ups is refused unless they go with it');
-- round 2 becomes final: it cannot be deleted, and it stops later numbers from moving
select public.audit_finalize((select v from ids where k = 'r2'), null, 'test');
select pg_temp.refused(format($q$select public.audit_round_delete(%L, 'wrong round')$q$, (select v from ids where k = 'r2')), 'round_final', 'a final round cannot be deleted');
select pg_temp.refused(format($q$select public.audit_round_delete(%L, 'wrong round', true, true)$q$, (select v from ids where k = 'r1')), 'renumber_blocked',
  'renumbering is refused when a later round is final');
insert into res select 'del1', public.audit_round_delete((select v from ids where k = 'r1'), 'wrong round', true, false);
reset role;

select pg_temp.ok((select (j ->> 'rounds_deleted')::int from res where k = 'del1') = 3, 'round 1 and its two recounts are gone');
select pg_temp.ok((select jsonb_array_length(j -> 'renumbered') from res where k = 'del1') = 0, 'without renumbering the numbers stay');
select pg_temp.ok((select array_agg(round_number order by round_number) from public.audit_rounds) = array[2, 3, 4], 'rounds 2, 3 and 4 remain');
select pg_temp.ok(not exists (select 1 from public.audit_round_items where engagement_id is not null and round_id not in (select id from public.audit_rounds)), 'no item is left behind');
select pg_temp.ok((select count(*) from public.audit_compilations) = 2 and (select count(*) from public.audit_assignments) = 3, 'compilations and assignments of the deleted rounds are gone');
select pg_temp.ok((select count(*) from public.audit_submissions) = 2 and (select count(*) from public.audit_count_events) = 2, 'their submissions and counts are gone');
select pg_temp.ok((select count(*) from public.activity_log where action = 'audit.round_deleted' and reason = 'wrong round') = 1, 'the deletion is logged with its reason');
select pg_temp.ok((select jsonb_array_length(old_value -> 'rounds') from public.activity_log where action = 'audit.round_deleted') = 3, 'the log keeps what each of the three rounds held');
select pg_temp.ok((select jsonb_array_length(old_value -> 'rounds' -> 0 -> 'differences') from public.activity_log where action = 'audit.round_deleted') = 2, 'including the differing items');
select pg_temp.ok(coalesce(current_setting('audit.purge', true), '') <> 'on', 'the delete switch is off again');

-- everywhere else the records still refuse to change
select pg_temp.fails('delete from public.audit_compilations', 'compilations still refuse a delete');
select pg_temp.fails('delete from public.audit_count_events', 'counts still refuse a delete');
select pg_temp.fails(format($q$delete from public.audit_rounds where id = %L$q$, (select v from ids where k = 'r3')), 'a compiled round still refuses a plain delete');
select pg_temp.fails(format($q$update public.audit_rounds set round_number = 9 where id = %L$q$, (select v from ids where k = 'r3')), 'a round still refuses a plain renumber');

-- renumber: delete round 3 (compiled); round 4 (open, with a count in it) moves to 3; final round 2 is before it and stays
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
insert into res select 'del2', public.audit_round_delete((select v from ids where k = 'r3'), 'duplicate', false, true);
reset role;
select pg_temp.ok((select j -> 'renumbered' -> 0 ->> 'from' from res where k = 'del2') = '4' and (select j -> 'renumbered' -> 0 ->> 'to' from res where k = 'del2') = '3', 'round 4 became round 3');
select pg_temp.ok((select array_agg(round_number order by round_number) from public.audit_rounds) = array[2, 3], 'the numbers are 2 and 3');
select pg_temp.ok((select round_number from public.audit_rounds where id = (select v from ids where k = 'r4')) = 3, 'it is the open round that moved');
select pg_temp.ok((select state from public.audit_rounds where id = (select v from ids where k = 'r2')) = 'final', 'the final round was not touched');

-- a new round takes the next free number
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
insert into ids select 'r5', (public.audit_individual_start('82000000-0000-0000-0000-000000000005', array['A1']) ->> 'round_id')::uuid;
reset role;
select pg_temp.ok((select round_number from public.audit_rounds where id = (select v from ids where k = 'r5')) = 4, 'the next new round is 4');

-- deleting a round that is still being counted works, and frees the person
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select public.audit_round_delete((select v from ids where k = 'r4'), 'started by mistake');
reset role;
select pg_temp.ok(not exists (select 1 from public.audit_assignments where auditor_id = '00000000-0000-0000-0000-0000000000c3'), 'the counter has nothing left open');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3');
select public.audit_individual_start('82000000-0000-0000-0000-000000000006', array['B1']);
reset role;
select pg_temp.ok(true, 'and can start a new Individual Audit');

rollback;
