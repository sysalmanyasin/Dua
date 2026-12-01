-- 0422_audit_recount_many — recount the differences of several Individual rounds together, in one new numbered round.
--
-- audit_round_recount_many(key, rounds[], assignee)
--   Takes every item that differs in the latest compile of each chosen round, and makes ONE new round out of them, given to one
--   person. It is a plain numbered round (the next number of the month, e.g. 31), not a lettered follow-up (25A), because it has no
--   single base round: base_round_id stays empty and each item points to the item it came from (source_item_id), so the earlier
--   count and difference are still shown to the counter, exactly as in audit_round_recount (0421).
--   * Individual engagements only, all the chosen rounds in the same month's engagement, each one 'compiled'.
--   * The same product (company + code) can differ in more than one chosen round. It appears once, taken from the round that was
--     compiled most recently. The number of items merged this way is returned and logged.
--     Items without a code cannot be matched, so each of them stays.
--   * The assignment is 'individual-self-pick', as in 0421, so a person with an Individual Audit already open cannot be given one
--     (assignee_busy). Quantities and prices are refreshed from today's stock. The assignee gets an in-app message.
--   * Needs audit.assign and audit.compile. Safe to repeat with the same key. The chosen rounds are not changed.
--   * next_mode is 'differences'; the round's name for the person is "Recount of rounds 12, 19, 25".
-- Nothing else changes. No table, policy or other function is touched.

create function public.audit_round_recount_many(p_key uuid, p_rounds uuid[], p_assignee uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_eng_id uuid; v_eng public.audit_engagements; v_rounds uuid[]; v_id uuid; v_owner uuid; v_asg uuid; v_num int; v_n int;
        v_before int; v_codes text[]; v_scope jsonb; v_label text; v_tname text; v_names text;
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

  v_rounds := coalesce((select array_agg(distinct x) from unnest(coalesce(p_rounds, '{}')) x where x is not null), '{}');
  if cardinality(v_rounds) < 1 or cardinality(v_rounds) > 50 then
    raise exception 'choose between 1 and 50 rounds' using errcode = '22023', hint = 'invalid_rounds';
  end if;
  if p_assignee is null or not public.audit_active_user(p_assignee) or not public.audit_user_can_count(p_assignee) then
    raise exception 'that person cannot count right now' using errcode = '22023', hint = 'auditor_unavailable';
  end if;

  if (select count(*) from public.audit_rounds where id = any (v_rounds)) <> cardinality(v_rounds) then
    raise exception 'round not found' using errcode = '22023', hint = 'round_not_found';
  end if;
  if (select count(distinct engagement_id) from public.audit_rounds where id = any (v_rounds)) <> 1 then
    raise exception 'those rounds belong to different audits' using errcode = '22023', hint = 'rounds_mixed';
  end if;
  select engagement_id into v_eng_id from public.audit_rounds where id = v_rounds[1];
  -- the monthly engagement row is the lock audit_individual_start and audit_round_recount take too, so numbers never race
  select * into v_eng from public.audit_engagements where id = v_eng_id for update;
  if v_eng.scope_type <> 'individual' then
    raise exception 'a recount is for Individual audits' using errcode = '22023', hint = 'recount_individual_only';
  end if;
  if v_eng.status <> 'open' then raise exception 'the engagement is not open' using errcode = '55000', hint = 'engagement_not_open'; end if;
  perform 1 from public.audit_rounds where id = any (v_rounds) order by id for update;
  if exists (select 1 from public.audit_rounds where id = any (v_rounds) and state <> 'compiled') then
    raise exception 'a chosen round is not compiled' using errcode = '55000', hint = 'round_not_compiled';
  end if;

  -- the differences of each round's latest compile; one row per product, from the most recently compiled round
  drop table if exists pg_temp.audit_many_pick;
  create temporary table audit_many_pick (round_item_id uuid primary key, position int, company text, code text, name text,
    system_qty numeric, retail_price numeric, counted_qty numeric, variance numeric, missing boolean, round_id uuid, compiled_at timestamptz) on commit drop;
  insert into audit_many_pick (round_item_id, position, company, code, name, system_qty, retail_price, counted_qty, variance, missing, round_id, compiled_at)
    select cr.round_item_id, cr.position, cr.company, cr.code, cr.name, cr.system_qty, cr.retail_price, cr.counted_qty, cr.variance, cr.missing,
           c.round_id, c.compiled_at
    from (select distinct on (round_id) id, round_id, compiled_at from public.audit_compilations
            where round_id = any (v_rounds) order by round_id, revision desc) c
    join public.audit_compiled_rows cr on cr.compilation_id = c.id and cr.variance <> 0;
  select count(*) into v_before from audit_many_pick;

  delete from audit_many_pick d using (
    select round_item_id, row_number() over (partition by company, code order by compiled_at desc, round_id desc, position) rn
      from audit_many_pick where code <> ''
  ) x where x.round_item_id = d.round_item_id and x.rn > 1;
  select count(*) into v_n from audit_many_pick;
  if v_n = 0 then raise exception 'there is nothing to count again' using errcode = '22023', hint = 'no_items'; end if;
  if v_n > 2000 then raise exception 'too many items' using errcode = '22023', hint = 'too_many_items'; end if;

  select coalesce(max(round_number), 0) + 1 into v_num from public.audit_rounds where engagement_id = v_eng.id and round_suffix is null;
  insert into public.audit_rounds (engagement_id, round_number, unit, created_by, idempotency_key, next_mode)
    values (v_eng.id, v_num, 'item', auth.uid(), p_key, 'differences') returning id into v_id;

  select coalesce(array_agg(distinct code) filter (where code <> ''), '{}') into v_codes from audit_many_pick;
  v_scope := jsonb_build_object('type', 'template', 'companies', '[]'::jsonb, 'codes', to_jsonb(v_codes));
  with live as materialized (
    select coalesce(nullif(btrim(p.company), ''), 'Unassigned Manufacturer') as company, coalesce(btrim(p.code), '') as code,
           coalesce(p.name, '') as name, coalesce(p.qty, 0) as qty, greatest(round(coalesce(p.price, 0), 2), 0) as price
    from public.audit_scope_products(v_scope) p
  )
  insert into public.audit_round_items (round_id, engagement_id, position, code, company, name, system_qty, retail_price,
      prev_variance, prev_counted, source_item_id, is_new)
    select v_id, v_eng.id, row_number() over (order by c.company, c.code, c.name, c.position, c.round_item_id), c.code, c.company,
           coalesce(nullif(l.name, ''), c.name), coalesce(l.qty, c.system_qty), coalesce(l.price, c.retail_price),
           case when not c.missing then c.variance end, case when not c.missing then c.counted_qty end, c.round_item_id, false
    from audit_many_pick c
    left join lateral (select x.name, x.qty, x.price from live x where x.company = c.company and x.code = c.code and c.code <> ''
                       order by x.qty desc limit 1) l on true;

  select string_agg(public.audit_round_label(r.round_number, r.round_suffix), ', ' order by r.round_number, r.round_suffix nulls first)
    into v_names from public.audit_rounds r where r.id = any (v_rounds);
  v_label := v_names;
  v_tname := left('Recount of round' || case when cardinality(v_rounds) = 1 then ' ' else 's ' end || v_names, 120);
  insert into public.audit_members (engagement_id, user_id, role, added_by) values (v_eng.id, p_assignee, 'counter', auth.uid())
    on conflict (engagement_id, user_id) do nothing;
  begin
    insert into public.audit_assignments (round_id, engagement_id, auditor_id, method, template_name, created_by)
      values (v_id, v_eng.id, p_assignee, 'individual-self-pick', v_tname, auth.uid()) returning id into v_asg;
  exception when unique_violation then
    raise exception 'that person already has an Individual Audit open' using errcode = '55000', hint = 'assignee_busy';
  end;
  insert into public.audit_assignment_items (assignment_id, round_id, engagement_id, round_item_id)
    select v_asg, v_id, v_eng.id, i.id from public.audit_round_items i where i.round_id = v_id;

  update public.audit_rounds set state = 'locked', locked_at = now(), version = version + 1 where id = v_id;
  update public.audit_rounds set state = 'counting', version = version + 1 where id = v_id;

  perform public.log_activity('audit.round_recount_many', 'audit_rounds', v_id::text, null,
    jsonb_build_object('sources', to_jsonb(v_rounds), 'labels', v_label, 'items', v_n, 'merged', v_before - v_n, 'assignee', p_assignee), null);
  perform public.ntf_send(p_assignee, 'audit.recount', 'A recount was given to you',
    v_n || case when v_n = 1 then ' item' else ' items' end || ' to count again (' || v_tname || ').', '/audit/individual',
    'audit.recount:' || v_id::text);
  return jsonb_build_object('round_id', v_id, 'assignment_id', v_asg, 'round_number', v_num, 'items', v_n,
    'merged', v_before - v_n, 'sources', cardinality(v_rounds), 'replay', false);
end $$;

revoke all on function public.audit_round_recount_many(uuid, uuid[], uuid) from public, anon, authenticated;
grant execute on function public.audit_round_recount_many(uuid, uuid[], uuid) to authenticated;
