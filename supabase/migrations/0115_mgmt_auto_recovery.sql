-- 0115_mgmt_auto_recovery: closing the Salary month recovers staff credit by itself, and what is left carries forward.
--
-- Before: the Salary sheet only calculated; "Salary deducted" and "Less generic" on Staff Credit were typed by hand (MGR-16),
-- so a month nobody typed into carried the WHOLE advance forward. Now, when the Salary month is closed:
--   owed        = previous balance + this month's credit entries          (the salary "advance", MGR-16 widened to include carry)
--   recoverable = max(0, HO salary + generic + custom columns)           (what the month can pay back)
--   recovered   = max(0, min(owed, recoverable))
--   less generic = min(recovered, generic)      salary deduction = recovered - less generic
--   carry       = owed - recovered                                       (becomes next month's Previous, as always)
-- The two deductions are the same ledger rows as before (kind salary_deduction / generic_deduction), set to those totals.
-- Revising a closed Salary month re-posts them. Nothing is edited or deleted: a change is a delta row with a reason (MGR-19).
-- JS twin: js/modules/manager/domain/salary.js salaryRecovery, same cases in tests/fixtures/manager-recovery-cases.json.

-- What a person owed on the first day of a month: opening (if in force) + every earlier row, deductions included.
create function public.mgmt_credit_prev(p_month date, p_staff uuid) returns numeric
language sql stable security definer set search_path = public, pg_temp as $$
  select case when o.id is not null and p_month < o.effective_month then 0
              else coalesce(o.amount, 0) + coalesce((select sum(e.amount) from public.mgmt_credit_entries e
                                                     where e.staff_id = p_staff and e.entry_date < p_month), 0) end
  from (select 1) one
  left join lateral (select id, effective_month, amount from public.mgmt_credit_openings
                     where staff_id = p_staff order by seq desc limit 1) o on true
$$;

-- The salary advance now includes what was carried in (it used to be this month's entries only).
create or replace function public.mgmt_advance_for(p_month date, p_staff uuid) returns numeric
language sql stable security definer set search_path = public, pg_temp as $$
  select public.mgmt_credit_prev(p_month, p_staff)
       + coalesce((select sum(amount) from public.mgmt_credit_entries
                   where staff_id = p_staff and kind = 'entry' and entry_date >= p_month and entry_date < (p_month + interval '1 month')::date), 0)
$$;

-- The plan for one person (internal; the screen repeats it in JS for live preview).
create function public.mgmt_recovery_for(p_month date, p_staff uuid, p_ho numeric, p_extras jsonb)
returns table (owed numeric, recoverable numeric, recovered numeric, less_generic numeric, salary_deduction numeric, carry numeric)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_owed numeric; v_gen numeric; v_can numeric; v_rec numeric; v_lg numeric;
begin
  v_owed := public.mgmt_rup(public.mgmt_advance_for(p_month, p_staff));
  v_gen := public.mgmt_generic_final_for(p_month, p_staff);
  v_can := greatest(0, public.mgmt_salary_net(p_ho, 0, v_gen, p_extras, p_month));
  v_rec := greatest(0, least(v_owed, v_can));
  v_lg := least(v_rec, greatest(v_gen, 0));
  return query select v_owed, v_can, v_rec, v_lg, v_rec - v_lg, v_owed - v_rec;
end $$;

-- Set a month's deduction TOTAL for one person by adding a delta row (internal; no permission check, callers have their own).
create function public.mgmt_post_deduction(p_month date, p_staff uuid, p_kind text, p_total numeric, p_reason text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare
  today date := (now() at time zone 'Asia/Karachi')::date;
  v_cur numeric; v_delta numeric; v_date date; v_id uuid; op public.mgmt_credit_openings;
begin
  select coalesce(-sum(amount), 0) into v_cur from public.mgmt_credit_entries
    where staff_id = p_staff and kind = p_kind and entry_date >= p_month and entry_date < (p_month + interval '1 month')::date;
  v_delta := p_total - v_cur;
  if v_delta = 0 then return false; end if;
  v_date := least(today, ((p_month + interval '1 month')::date - 1));
  select * into op from public.mgmt_credit_openings where staff_id = p_staff order by seq desc limit 1;
  if op.id is not null and v_date < op.effective_month then return false; end if; -- month is before their opening: nothing to recover
  insert into public.mgmt_credit_entries (staff_id, entry_date, kind, amount, description, source, reason, created_by)
    values (p_staff, v_date, p_kind, -v_delta,
            case p_kind when 'salary_deduction' then 'Salary deduction' else 'Less generic' end, 'manual', left(p_reason, 200), auth.uid())
    returning id into v_id;
  perform public.log_activity('mgmt.credit_deduction_set', 'mgmt_credit_entries', v_id::text,
    jsonb_build_object('staff_id', p_staff, 'month', p_month, 'kind', p_kind, 'total', v_cur),
    jsonb_build_object('total', p_total, 'auto', true), left(p_reason, 200));
  return true;
end $$;

-- Post the plan for every stored salary row of a month. Returns how many deduction rows were added.
create function public.mgmt_post_recovery(p_month date, p_reason text) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_sheet uuid; cur public.mgmt_salary_rows; r record; n int := 0;
begin
  select id into v_sheet from public.mgmt_sheets where month = p_month and kind = 'salary';
  if v_sheet is null then return 0; end if;
  for cur in select distinct on (x.staff_id) x.* from public.mgmt_salary_rows x where x.sheet_id = v_sheet order by x.staff_id, x.revision desc loop
    select * into r from public.mgmt_recovery_for(p_month, cur.staff_id, cur.ho_salary, cur.extras);
    if public.mgmt_post_deduction(p_month, cur.staff_id, 'generic_deduction', r.less_generic, p_reason) then n := n + 1; end if;
    if public.mgmt_post_deduction(p_month, cur.staff_id, 'salary_deduction', r.salary_deduction, p_reason) then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- ───────── Salary month: advance now includes the carry; two more columns for the screen ─────────
drop function public.mgmt_salary_month(date);
create function public.mgmt_salary_month(p_month date)
returns table (staff_id uuid, full_name text, staff_code text, designation text, sort_order integer, active boolean, has_row boolean,
               revision integer, ho_salary numeric, ho_carried boolean, days integer, extras jsonb, advance numeric, advance_live numeric,
               generic numeric, generic_live numeric, credit_deduction numeric, net numeric, closed boolean, entries jsonb,
               prev_balance numeric, generic_deduction numeric)
language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare v_sheet public.mgmt_sheets; v_closed boolean;
begin
  if not (public.has_perm('mgmt.salary') or public.has_perm('mgmt.salary_view')) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_month is null or p_month <> date_trunc('month', p_month)::date then raise exception 'month must be the first day of a month'; end if;
  select * into v_sheet from public.mgmt_sheets where month = p_month and kind = 'salary';
  v_closed := v_sheet.closed_at is not null;
  return query
  with cur as (
    select distinct on (r.staff_id) r.* from public.mgmt_salary_rows r where r.sheet_id = v_sheet.id order by r.staff_id, r.revision desc
  ), carry as (
    select distinct on (r.staff_id) r.staff_id, r.ho_salary from public.mgmt_salary_rows r join public.mgmt_sheets s on s.id = r.sheet_id
    where s.kind = 'salary' and s.month < p_month order by r.staff_id, s.month desc, r.revision desc
  ), adv as (
    select e.staff_id,
      coalesce(sum(e.amount) filter (where e.kind = 'entry'), 0) as a,
      coalesce(-sum(e.amount) filter (where e.kind = 'salary_deduction'), 0) as cd,
      coalesce(-sum(e.amount) filter (where e.kind = 'generic_deduction'), 0) as gd,
      coalesce(jsonb_agg(jsonb_build_object('entry_date', e.entry_date, 'description', e.description, 'amount', e.amount)
        order by e.entry_date, e.seq) filter (where e.kind = 'entry'), '[]'::jsonb) as ent
    from public.mgmt_credit_entries e where e.entry_date >= p_month and e.entry_date < (p_month + interval '1 month')::date group by e.staff_id
  ), base as (
    select s.id as sid, s.full_name as fname, d.staff_code as scode, d.designation as desg, coalesce(d.sort_order, 999) as so, s.active as act,
      (cur.id is not null) as hr, cur.revision as rev, coalesce(cur.ho_salary, carry.ho_salary, 0) as ho,
      (cur.id is null and carry.staff_id is not null) as carried, coalesce(cur.days, 31) as dys, coalesce(cur.extras, '{}'::jsonb) as ex,
      public.mgmt_credit_prev(p_month, s.id) as pv,
      coalesce(adv.a, 0) + public.mgmt_credit_prev(p_month, s.id) as adv_live, public.mgmt_generic_final_for(p_month, s.id) as gen_live,
      coalesce(adv.cd, 0) as cdd, coalesce(adv.gd, 0) as gdd,
      coalesce(adv.ent, '[]'::jsonb) as ent, cur.advance_used as au, cur.generic_used as gu, cur.net as saved_net
    from public.staff s
    left join public.mgmt_staff_details d on d.staff_id = s.id
    left join cur on cur.staff_id = s.id
    left join carry on carry.staff_id = s.id
    left join adv on adv.staff_id = s.id
    where s.active or cur.id is not null
  )
  select b.sid, b.fname, b.scode, b.desg, b.so, b.act, b.hr, b.rev, b.ho, b.carried, b.dys, b.ex,
    case when v_closed and b.hr then b.au else b.adv_live end,
    b.adv_live,
    case when v_closed and b.hr then b.gu else b.gen_live end,
    b.gen_live, b.cdd,
    case when v_closed and b.hr then b.saved_net else public.mgmt_salary_net(b.ho, b.adv_live, b.gen_live, b.ex, p_month) end,
    v_closed, b.ent, b.pv, b.gdd
  from base b order by b.so, b.fname, b.sid;
end $$;

-- ───────── closing the Salary month posts the recovery ─────────
create or replace function public.mgmt_sheet_close(p_month date, p_kind text, p_key uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  cached jsonb; v_sheet public.mgmt_sheets; cur public.mgmt_salary_rows; v_adv numeric; v_gen numeric; v_net numeric; n int := 0; v_posted int := 0; res jsonb;
begin
  if not public.has_perm('mgmt.close_month') then raise exception 'not allowed' using errcode = '42501'; end if;
  cached := public.mgmt_idem_get(p_key, 'sheet_close');
  if cached is not null then return cached; end if;
  if p_kind not in ('salary', 'generic', 'incentive', 'petty') then raise exception 'unknown sheet'; end if;
  select * into v_sheet from public.mgmt_sheets where month = p_month and kind = p_kind for update;
  if not found then raise exception 'there is nothing saved for that month yet'; end if;
  if v_sheet.closed_at is not null then raise exception 'this month is already closed'; end if;
  if p_kind = 'salary' and exists (select 1 from public.mgmt_sheets where month = p_month and kind = 'generic' and closed_at is null) then
    raise exception 'close the Generic sheet for that month first';
  end if;
  if p_kind = 'salary' then
    for cur in select distinct on (r.staff_id) r.* from public.mgmt_salary_rows r where r.sheet_id = v_sheet.id order by r.staff_id, r.revision desc loop
      v_adv := public.mgmt_rup(public.mgmt_advance_for(p_month, cur.staff_id));
      v_gen := public.mgmt_generic_final_for(p_month, cur.staff_id);
      v_net := public.mgmt_salary_net(cur.ho_salary, v_adv, v_gen, cur.extras, p_month);
      if v_adv <> cur.advance_used or v_gen <> cur.generic_used or v_net <> cur.net then
        insert into public.mgmt_salary_rows (sheet_id, staff_id, revision, ho_salary, days, extras, advance_used, generic_used, net, reason, created_by)
          values (v_sheet.id, cur.staff_id, cur.revision + 1, cur.ho_salary, cur.days, cur.extras, v_adv, v_gen, v_net, 'month close snapshot', auth.uid());
        n := n + 1;
      end if;
    end loop;
    v_posted := public.mgmt_post_recovery(p_month, 'salary month close');
  end if;
  update public.mgmt_sheets set closed_at = now(), closed_by = auth.uid() where id = v_sheet.id;
  perform public.log_activity('mgmt.sheet_closed', 'mgmt_sheets', v_sheet.id::text, null,
    jsonb_build_object('month', p_month, 'kind', p_kind, 'rows_refreshed', n, 'credit_rows_posted', v_posted), null);
  res := jsonb_build_object('sheet_id', v_sheet.id, 'rows_refreshed', n, 'credit_rows_posted', v_posted);
  perform public.mgmt_idem_put(p_key, 'sheet_close', res);
  return res;
end $$;

-- ───────── revising a closed Salary month re-posts the recovery ─────────
-- Same body as 0104's mgmt_salary_save with one addition at the end (marked).
create or replace function public.mgmt_salary_save(p_month date, p_rows jsonb, p_reason text, p_key uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  today date := (now() at time zone 'Asia/Karachi')::date;
  cached jsonb; v_sheet public.mgmt_sheets; e jsonb; cur public.mgmt_salary_rows; v_staff uuid; kv record;
  v_ho numeric; v_days int; v_extras jsonb; n numeric; v_adv numeric; v_gen numeric; v_net numeric;
  v_changed int := 0; v_same int := 0; v_posted int := 0; res jsonb; v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if not public.has_perm('mgmt.salary') then raise exception 'not allowed' using errcode = '42501'; end if;
  cached := public.mgmt_idem_get(p_key, 'salary_save');
  if cached is not null then return cached; end if;
  if p_month is null or p_month <> date_trunc('month', p_month)::date or p_month > date_trunc('month', today)::date or p_month < date '2000-01-01' then
    raise exception 'pick a month that has begun, as the first of the month';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 300 then raise exception 'rows must be a list of at most 300'; end if;
  insert into public.mgmt_sheets (month, kind, created_by) values (p_month, 'salary', auth.uid()) on conflict (month, kind) do nothing;
  select * into v_sheet from public.mgmt_sheets where month = p_month and kind = 'salary' for update;
  if v_sheet.closed_at is not null and (v_reason is null or length(v_reason) < 3) then raise exception 'this month is closed: a reason is required to revise it'; end if;
  if v_reason is not null and length(v_reason) > 200 then raise exception 'reason is too long'; end if;

  for e in select * from jsonb_array_elements(p_rows) loop
    if coalesce(e ->> 'staff_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'a row has no valid staff id'; end if;
    v_staff := (e ->> 'staff_id')::uuid;
    if not exists (select 1 from public.staff where id = v_staff) then raise exception 'unknown staff member'; end if;
    if coalesce(e ->> 'ho_salary', '') !~ '^-?[0-9]+(\.[0-9]+)?$' then raise exception 'HO salary must be a number'; end if;
    v_ho := public.mgmt_rup((e ->> 'ho_salary')::numeric);
    if abs(v_ho) > 1000000000 then raise exception 'an amount is out of range'; end if;
    if coalesce(e ->> 'days', '31') !~ '^[0-9]{1,2}$' then raise exception 'days must be 0 to 31'; end if;
    v_days := coalesce(e ->> 'days', '31')::int;
    if v_days > 31 then raise exception 'days must be 0 to 31'; end if;
    v_extras := '{}'::jsonb;
    if e ? 'extras' and jsonb_typeof(e -> 'extras') <> 'object' then raise exception 'extras must be an object'; end if;
    for kv in select key, value from jsonb_each_text(coalesce(e -> 'extras', '{}'::jsonb)) loop
      if not exists (select 1 from public.mgmt_salary_columns c where c.id::text = kv.key and c.active_from <= p_month
                     and (c.retired_from is null or p_month < c.retired_from)) then
        raise exception 'unknown or retired salary column';
      end if;
      if kv.value !~ '^-?[0-9]+(\.[0-9]+)?$' then raise exception 'column amounts must be numbers'; end if;
      n := public.mgmt_rup(kv.value::numeric);
      if abs(n) > 1000000000 then raise exception 'an amount is out of range'; end if;
      if n <> 0 then v_extras := v_extras || jsonb_build_object(kv.key, n); end if;
    end loop;
    v_adv := public.mgmt_advance_for(p_month, v_staff);
    v_gen := public.mgmt_generic_final_for(p_month, v_staff);
    v_net := public.mgmt_salary_net(v_ho, v_adv, v_gen, v_extras, p_month);
    select * into cur from public.mgmt_salary_rows where sheet_id = v_sheet.id and staff_id = v_staff order by revision desc limit 1;
    if cur.id is null and v_ho = 0 and v_extras = '{}'::jsonb and v_days = 31 then continue; end if;
    if cur.id is not null and cur.ho_salary = v_ho and cur.days = v_days and cur.extras = v_extras
       and cur.advance_used = public.mgmt_rup(v_adv) and cur.generic_used = v_gen then
      v_same := v_same + 1; continue;
    end if;
    insert into public.mgmt_salary_rows (sheet_id, staff_id, revision, ho_salary, days, extras, advance_used, generic_used, net, reason, created_by)
      values (v_sheet.id, v_staff, coalesce(cur.revision + 1, 0), v_ho, v_days, v_extras, public.mgmt_rup(v_adv), v_gen, v_net, v_reason, auth.uid());
    v_changed := v_changed + 1;
  end loop;

  if v_changed > 0 then
    perform public.log_activity('mgmt.salary_saved', 'mgmt_sheets', v_sheet.id::text, null,
      jsonb_build_object('month', p_month, 'rows_changed', v_changed, 'closed', v_sheet.closed_at is not null), v_reason);
    -- NEW in 0115: a revised CLOSED month re-posts the credit recovery (delta rows, with the reason)
    if v_sheet.closed_at is not null then v_posted := public.mgmt_post_recovery(p_month, coalesce(v_reason, 'salary revision')); end if;
  end if;
  res := jsonb_build_object('sheet_id', v_sheet.id, 'changed', v_changed, 'unchanged', v_same, 'credit_rows_posted', v_posted);
  perform public.mgmt_idem_put(p_key, 'salary_save', res);
  return res;
end $$;

-- ───────── grants (new helpers are internal only) ─────────
revoke all on function public.mgmt_credit_prev(date, uuid), public.mgmt_recovery_for(date, uuid, numeric, jsonb),
  public.mgmt_post_deduction(date, uuid, text, numeric, text), public.mgmt_post_recovery(date, text),
  public.mgmt_salary_month(date), public.mgmt_sheet_close(date, text, uuid), public.mgmt_salary_save(date, jsonb, text, uuid)
  from public, anon, authenticated;
grant execute on function public.mgmt_salary_month(date), public.mgmt_sheet_close(date, text, uuid),
  public.mgmt_salary_save(date, jsonb, text, uuid) to authenticated;
