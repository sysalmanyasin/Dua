-- 0421_audit_recount_and_delete — recount chosen differences with someone, and delete a round completely.
--
-- 1. audit_round_recount(key, base_round, items[], assignee)
--    From a compiled Individual round, makes the next lettered round (25 -> 25A) out of the items the caller picked, and gives it to
--    one person. It is the same carry-over as audit_round_next (previous count and difference kept, quantities and prices refreshed
--    from today's stock), but the items are chosen by hand instead of "all differences / company / sample", and a person is named.
--      * Individual engagements only. The assignment uses the existing 'individual-self-pick' method, so everything that already
--        reads Individual rounds (counting screens, auto-compile on submit, the monthly overview, live progress) works unchanged.
--        One consequence, on purpose: a person has one open Individual round at a time, so a recount cannot be given to someone
--        who still has one open (assignee_busy).
--      * Needs audit.assign and audit.compile. The assignee must be active and allowed to count.
--      * Safe to repeat with the same key. The assignee gets an in-app message.
--    audit_rounds.next_mode gains the value 'selected'.
--
-- 2. audit_round_delete(round, reason, with_followups, renumber)
--    Owner only (administrator). Removes a round and everything under it, and closes the gap in the numbering.
--      * Refuses a final round, a round that has follow-up rounds (unless with_followups), and a round whose conflicts are used by
--        another round's final snapshot.
--      * What was deleted is written to the activity log first: round, people, item count, the last compile's totals, and its
--        differing items (up to 300). That record is the only trace left, and it is kept.
--      * Renumbering only moves later NON-final rounds down by one. If a later round is final it is refused (renumber_blocked);
--        delete without renumbering instead. Lettered follow-ups keep their letter and move with their number.
--    The audit tables are append-only by design (triggers refuse DELETE, and refuse changing a round's number). Those triggers now
--    let exactly this function through, by a transaction-local flag it sets itself ('audit.purge'). Nothing else changes: outside
--    this function every one of those rows still refuses to change, and only a draft round can be deleted.

-- ───────── 1. next_mode accepts 'selected' ─────────
alter table public.audit_rounds drop constraint audit_rounds_next_mode_check;
alter table public.audit_rounds add constraint audit_rounds_next_mode_check
  check (next_mode in ('differences', 'company', 'spot', 'selected'));

-- ───────── 2. guards let audit_round_delete through, and only it ─────────
create or replace function public.audit_append_only() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' and current_setting('audit.purge', true) = 'on' then return old; end if;
  raise exception '% rows never change', tg_table_name using errcode = '55000', hint = 'append_only';
end $$;

create or replace function public.audit_round_items_guard() returns trigger language plpgsql set search_path = public as $$
declare v_state text;
begin
  if tg_op = 'DELETE' and current_setting('audit.purge', true) = 'on' then return old; end if;
  if tg_op = 'UPDATE' then
    raise exception 'round items never change' using errcode = '55000', hint = 'items_frozen';
  end if;
  select state into v_state from public.audit_rounds where id = case when tg_op = 'DELETE' then old.round_id else new.round_id end;
  if v_state is not null and v_state <> 'draft' then
    raise exception 'round items are frozen once the round is locked' using errcode = '55000', hint = 'items_frozen';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

create or replace function public.audit_rounds_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if current_setting('audit.purge', true) = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    -- during a purge a round may only be renumbered (its number and version move, nothing else), to close the gap
    if new.round_number is distinct from old.round_number
       and (to_jsonb(new) - 'round_number' - 'version' - 'updated_at') = (to_jsonb(old) - 'round_number' - 'version' - 'updated_at') then
      return new;
    end if;
  end if;
  if tg_op = 'DELETE' then
    if old.state <> 'draft' then
      raise exception 'only a draft round can be deleted' using errcode = '55000', hint = 'round_not_draft';
    end if;
    return old;
  end if;
  if old.state = 'final' then
    raise exception 'a final round cannot change' using errcode = '55000', hint = 'round_final';
  end if;
  if new.engagement_id is distinct from old.engagement_id or new.round_number is distinct from old.round_number
     or new.round_suffix is distinct from old.round_suffix or new.unit is distinct from old.unit
     or new.base_round_id is distinct from old.base_round_id or new.idempotency_key is distinct from old.idempotency_key
     or new.created_by is distinct from old.created_by then
    raise exception 'round identity cannot change' using errcode = '55000', hint = 'round_identity';
  end if;
  if new.state <> old.state and not ((old.state, new.state) in
     (('draft', 'locked'), ('locked', 'counting'), ('counting', 'compiled'), ('compiled', 'counting'), ('compiled', 'final'))) then
    raise exception 'illegal round move % to %', old.state, new.state using errcode = '55000', hint = 'illegal_transition';
  end if;
  return new;
end $$;

-- ───────── 3. who may be given a count (the same rule audit_people shows) ─────────
create function public.audit_user_can_count(p_user uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.profiles pr
    where pr.user_id = p_user
      and (pr.role_template = 'admin'
           or ((exists (select 1 from public.role_permissions rp where rp.role = pr.role_template and rp.perm_key = 'audit.count')
                or exists (select 1 from public.user_permissions up where up.user_id = pr.user_id and up.perm_key = 'audit.count' and up.effect = 'grant'))
               and not exists (select 1 from public.user_permissions up where up.user_id = pr.user_id and up.perm_key = 'audit.count' and up.effect = 'deny')))
  )
$$;

-- ───────── 4. recount chosen items with one person ─────────
create function public.audit_round_recount(p_key uuid, p_base_round uuid, p_items uuid[], p_assignee uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare b public.audit_rounds; v_eng public.audit_engagements; v_id uuid; v_owner uuid; v_asg uuid; v_comp uuid; v_max text; v_suffix text;
        v_items uuid[]; v_codes text[]; v_scope jsonb; v_n int; v_tname text; v_label text;
begin
  perform public.audit_require('audit.assign');
  perform public.audit_require('audit.compile');
  if p_key is null then raise exception 'a key is required' using errcode = '22023', hint = 'key_required'; end if;

  select r.id, r.created_by into v_id, v_owner from public.audit_rounds r where r.idempotency_key = p_key;
  if found then
    if v_owner <> auth.uid() then raise exception 'this key belongs to someone else' using errcode = '42501', hint = 'key_in_use'; end if;
    select a.id into v_asg from public.audit_assignments a where a.round_id = v_id and a.status <> 'revoked' order by a.created_at limit 1;
    return jsonb_build_object('round_id', v_id, 'assignment_id', v_asg, 'replay', true);
  end if;

  v_items := coalesce((select array_agg(distinct x) from unnest(coalesce(p_items, '{}')) x where x is not null), '{}');
  if cardinality(v_items) < 1 or cardinality(v_items) > 2000 then
    raise exception 'choose between 1 and 2000 items' using errcode = '22023', hint = 'invalid_items';
  end if;
  if p_assignee is null or not public.audit_active_user(p_assignee) or not public.audit_user_can_count(p_assignee) then
    raise exception 'that person cannot count right now' using errcode = '22023', hint = 'auditor_unavailable';
  end if;

  select * into b from public.audit_rounds where id = p_base_round for update;
  if not found then raise exception 'round not found' using errcode = '22023', hint = 'round_not_found'; end if;
  -- the monthly engagement row is the lock audit_individual_start takes too, so a new round and a recount never race on the number
  select * into v_eng from public.audit_engagements where id = b.engagement_id for update;
  if v_eng.scope_type <> 'individual' then
    raise exception 'a recount is for Individual audits' using errcode = '22023', hint = 'recount_individual_only';
  end if;
  if v_eng.status <> 'open' then raise exception 'the engagement is not open' using errcode = '55000', hint = 'engagement_not_open'; end if;
  if b.state <> 'compiled' then raise exception 'the round is not compiled' using errcode = '55000', hint = 'round_not_compiled'; end if;

  select id into v_comp from public.audit_compilations where round_id = p_base_round order by revision desc limit 1;
  if (select count(*) from public.audit_compiled_rows cr where cr.compilation_id = v_comp and cr.round_item_id = any (v_items)) <> cardinality(v_items) then
    raise exception 'an item is not in this round' using errcode = '22023', hint = 'item_not_in_round';
  end if;

  select coalesce(max(round_suffix), '') into v_max from public.audit_rounds
    where engagement_id = b.engagement_id and round_number = b.round_number and round_suffix is not null;
  if v_max = 'Z' then raise exception 'no more lettered rounds' using errcode = '55000', hint = 'suffix_exhausted'; end if;
  v_suffix := case when v_max = '' then 'A' else chr(ascii(v_max) + 1) end;

  insert into public.audit_rounds (engagement_id, round_number, round_suffix, unit, base_round_id, created_by, idempotency_key, next_mode)
    values (b.engagement_id, b.round_number, v_suffix, b.unit, p_base_round, auth.uid(), p_key, 'selected')
    returning id into v_id;

  -- today's stock for the chosen products, read once (the same refresh audit_round_next does)
  select coalesce(array_agg(distinct cr.code) filter (where cr.code <> ''), '{}') into v_codes
    from public.audit_compiled_rows cr where cr.compilation_id = v_comp and cr.round_item_id = any (v_items);
  v_scope := jsonb_build_object('type', 'template', 'companies', '[]'::jsonb, 'codes', to_jsonb(v_codes));

  with live as materialized (
    select coalesce(nullif(btrim(p.company), ''), 'Unassigned Manufacturer') as company, coalesce(btrim(p.code), '') as code,
           coalesce(p.name, '') as name, coalesce(p.qty, 0) as qty, greatest(round(coalesce(p.price, 0), 2), 0) as price
    from public.audit_scope_products(v_scope) p
  )
  insert into public.audit_round_items (round_id, engagement_id, position, code, company, name, system_qty, retail_price,
      prev_variance, prev_counted, source_item_id, is_new)
    select v_id, b.engagement_id, row_number() over (order by c.company, c.code, c.name, c.position), c.code, c.company,
           coalesce(nullif(l.name, ''), c.name), coalesce(l.qty, c.system_qty), coalesce(l.price, c.retail_price),
           case when not c.missing then c.variance end, case when not c.missing then c.counted_qty end, c.round_item_id, false
    from public.audit_compiled_rows c
    left join lateral (select x.name, x.qty, x.price from live x where x.company = c.company and x.code = c.code and c.code <> ''
                       order by x.qty desc limit 1) l on true
    where c.compilation_id = v_comp and c.round_item_id = any (v_items);
  get diagnostics v_n = row_count;

  v_label := public.audit_round_label(b.round_number, b.round_suffix);
  v_tname := 'Recount of round ' || v_label;
  insert into public.audit_members (engagement_id, user_id, role, added_by) values (b.engagement_id, p_assignee, 'counter', auth.uid())
    on conflict (engagement_id, user_id) do nothing;
  begin
    insert into public.audit_assignments (round_id, engagement_id, auditor_id, method, template_name, created_by)
      values (v_id, b.engagement_id, p_assignee, 'individual-self-pick', v_tname, auth.uid()) returning id into v_asg;
  exception when unique_violation then
    raise exception 'that person already has an Individual Audit open' using errcode = '55000', hint = 'assignee_busy';
  end;
  insert into public.audit_assignment_items (assignment_id, round_id, engagement_id, round_item_id)
    select v_asg, v_id, b.engagement_id, i.id from public.audit_round_items i where i.round_id = v_id;

  update public.audit_rounds set state = 'locked', locked_at = now(), version = version + 1 where id = v_id;
  update public.audit_rounds set state = 'counting', version = version + 1 where id = v_id;

  perform public.log_activity('audit.round_recount', 'audit_rounds', v_id::text, null,
    jsonb_build_object('base', p_base_round, 'suffix', v_suffix, 'items', v_n, 'assignee', p_assignee), null);
  perform public.ntf_send(p_assignee, 'audit.recount', 'A recount was given to you',
    v_label || ': ' || v_n || case when v_n = 1 then ' item' else ' items' end || ' to count again.', '/audit/individual',
    'audit.recount:' || v_id::text);
  return jsonb_build_object('round_id', v_id, 'assignment_id', v_asg, 'round_number', b.round_number, 'round_suffix', v_suffix,
    'items', v_n, 'replay', false);
end $$;

-- ───────── 5. delete a round completely ─────────
create function public.audit_round_delete(p_round uuid, p_reason text, p_with_followups boolean default false, p_renumber boolean default true)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare root public.audit_rounds; v_eng public.audit_engagements; v_set uuid[]; v_snap jsonb; v_labels jsonb; v_map jsonb := '[]'::jsonb;
        v_nums int[]; v_n int;
begin
  perform public.audit_require('audit.manage');
  if not exists (select 1 from public.profiles pr where pr.user_id = auth.uid() and pr.role_template = 'admin') then
    raise exception 'only the owner can delete a round' using errcode = '42501', hint = 'not_allowed';
  end if;
  if p_reason is null or length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023', hint = 'reason_required'; end if;

  select * into root from public.audit_rounds where id = p_round;
  if not found then raise exception 'round not found' using errcode = '22023', hint = 'round_not_found'; end if;
  select * into v_eng from public.audit_engagements where id = root.engagement_id for update;
  select * into root from public.audit_rounds where id = p_round for update;
  if not found then raise exception 'round not found' using errcode = '22023', hint = 'round_not_found'; end if;

  with recursive t(id) as (
    select id from public.audit_rounds where id = p_round
    union
    select r.id from public.audit_rounds r join t on r.base_round_id = t.id
  ) select array_agg(id) into v_set from t;
  perform 1 from public.audit_rounds where id = any (v_set) for update;

  if exists (select 1 from public.audit_rounds where id = any (v_set) and state = 'final') then
    raise exception 'a final round cannot be deleted' using errcode = '55000', hint = 'round_final';
  end if;
  if cardinality(v_set) > 1 and not coalesce(p_with_followups, false) then
    raise exception 'this round has follow-up rounds' using errcode = '55000', hint = 'round_has_followups';
  end if;
  if exists (
    select 1 from public.audit_final_lines fl
    join public.audit_finals f on f.id = fl.final_id
    join public.audit_conflicts k on k.id = fl.conflict_id
    where f.round_id <> all (v_set)
      and (k.a_round_id = any (v_set) or k.b_round_id = any (v_set)
           or k.compilation_id in (select c.id from public.audit_compilations c where c.round_id = any (v_set)))
  ) then
    raise exception 'another round''s final snapshot uses this round' using errcode = '55000', hint = 'round_in_final';
  end if;
  if coalesce(p_renumber, true) and root.round_suffix is null and exists (
    select 1 from public.audit_rounds where engagement_id = root.engagement_id and round_number > root.round_number and state = 'final'
  ) then
    raise exception 'a later round is final, so the numbers cannot move' using errcode = '55000', hint = 'renumber_blocked';
  end if;

  -- what is about to disappear, kept in the activity log
  select coalesce(jsonb_agg(public.audit_round_label(r.round_number, r.round_suffix) order by r.round_number, r.round_suffix nulls first), '[]'::jsonb)
    into v_labels from public.audit_rounds r where r.id = any (v_set);
  select jsonb_build_object('engagement', v_eng.name, 'month', v_eng.scope_month, 'rounds', coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'label', public.audit_round_label(r.round_number, r.round_suffix), 'state', r.state,
      'people', (select coalesce(jsonb_agg(public.audit_person_name(a.auditor_id)), '[]'::jsonb)
                   from public.audit_assignments a where a.round_id = r.id and a.status <> 'revoked'),
      'items', (select count(*) from public.audit_round_items i where i.round_id = r.id),
      'compile', (select jsonb_build_object('revision', c.revision, 'compiled_at', c.compiled_at, 'items', c.item_count,
                          'differences', c.variance_count, 'value', c.variance_value)
                    from public.audit_compilations c where c.round_id = r.id order by c.revision desc limit 1),
      'differences', (select coalesce(jsonb_agg(jsonb_build_object('code', x.code, 'name', x.name, 'company', x.company,
                          'system', x.system_qty, 'counted', x.counted_qty, 'variance', x.variance, 'value', x.variance_value)
                          order by x.position), '[]'::jsonb)
                        from (select cr.* from public.audit_compiled_rows cr
                              where cr.compilation_id = (select c2.id from public.audit_compilations c2 where c2.round_id = r.id
                                                          order by c2.revision desc limit 1) and cr.variance <> 0
                              order by cr.position limit 300) x)
    ) order by r.round_number, r.round_suffix nulls first), '[]'::jsonb))
    into v_snap from public.audit_rounds r where r.id = any (v_set);
  perform public.log_activity('audit.round_deleted', 'audit_rounds', p_round::text, v_snap,
    jsonb_build_object('deleted', v_labels, 'renumber', coalesce(p_renumber, true) and root.round_suffix is null), btrim(p_reason));

  perform set_config('audit.purge', 'on', true);
  delete from public.audit_scan_events where assignment_id in (select a.id from public.audit_assignments a where a.round_id = any (v_set));
  delete from public.audit_conflicts k where k.a_round_id = any (v_set) or k.b_round_id = any (v_set)
    or k.compilation_id in (select c.id from public.audit_compilations c where c.round_id = any (v_set));
  delete from public.audit_corrections where round_id = any (v_set);
  delete from public.audit_compiled_rows where compilation_id in (select c.id from public.audit_compilations c where c.round_id = any (v_set));
  delete from public.audit_compilations where round_id = any (v_set);
  delete from public.audit_submission_lines where submission_id in (select s.id from public.audit_submissions s where s.round_id = any (v_set));
  delete from public.audit_submissions where round_id = any (v_set);
  delete from public.audit_count_events where round_id = any (v_set);
  delete from public.audit_assignment_items where round_id = any (v_set);
  delete from public.audit_assignments where round_id = any (v_set);
  delete from public.audit_round_items where round_id = any (v_set);
  delete from public.audit_rounds where id = any (v_set);

  -- close the gap: every later numbered round moves down by one, in order, so a number is always free when it is taken
  if coalesce(p_renumber, true) and root.round_suffix is null then
    select coalesce(array_agg(n order by n), '{}') into v_nums
      from (select distinct round_number as n from public.audit_rounds
              where engagement_id = root.engagement_id and round_number > root.round_number) q;
    foreach v_n in array v_nums loop
      update public.audit_rounds set round_number = round_number - 1, version = version + 1
        where engagement_id = root.engagement_id and round_number = v_n;
      v_map := v_map || jsonb_build_array(jsonb_build_object('from', v_n, 'to', v_n - 1));
    end loop;
  end if;
  perform set_config('audit.purge', 'off', true);

  return jsonb_build_object('deleted', v_labels, 'rounds_deleted', cardinality(v_set), 'renumbered', v_map);
end $$;

-- ───────── 6. grants ─────────
revoke all on function public.audit_user_can_count(uuid) from public, anon, authenticated;
revoke all on function public.audit_round_recount(uuid, uuid, uuid[], uuid) from public, anon, authenticated;
revoke all on function public.audit_round_delete(uuid, text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.audit_round_recount(uuid, uuid, uuid[], uuid), public.audit_round_delete(uuid, text, boolean, boolean) to authenticated;
