-- 1808: staff credit carries the SALARY MONTH it belongs to (owner rule: salaries are paid around the 12th of the next month, so
-- credit taken before then can still belong to last month). The entry keeps its real date; book_date is what totals go by.
-- salary_month is null on older and hand-typed rows: they count by their date, as before.
alter table public.mgmt_credit_entries
  add column salary_month date check (salary_month = date_trunc('month', salary_month::timestamp)::date);
alter table public.mgmt_credit_entries
  add column book_date date generated always as (coalesce(salary_month, entry_date)) stored;
create index mgmt_credit_entries_staff_book on public.mgmt_credit_entries (staff_id, book_date);

-- A reversal always lands in the same month as the entry it cancels, whoever makes it.
create function public.mgmt_credit_reversal_month() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.reverses_id is not null then
    select salary_month into new.salary_month from public.mgmt_credit_entries where id = new.reverses_id;
  end if;
  return new;
end $$;
revoke all on function public.mgmt_credit_reversal_month() from public, anon, authenticated;
create trigger mgmt_credit_entries_reversal_month before insert on public.mgmt_credit_entries
  for each row execute function public.mgmt_credit_reversal_month();

-- The months the Credit Inbox may file into, and whether each one's salary is still open.
create function public.mgmt_inbox_months() returns table (month date, is_open boolean)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare cur date := date_trunc('month', now() at time zone 'Asia/Karachi')::date;
begin
  if not (public.has_perm('mgmt.inbox_file') and public.has_perm('mgmt.credit_manage')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select x.m, not exists (select 1 from public.mgmt_sheets s where s.month = x.m and s.kind = 'salary' and s.closed_at is not null)
    from (values (cur), ((cur - interval '1 month')::date)) x(m) order by x.m desc;
end $$;
revoke all on function public.mgmt_inbox_months() from public, anon, authenticated;
grant execute on function public.mgmt_inbox_months() to authenticated;

-- ───────── the same functions as before, now totalling by book_date ─────────
create or replace function public.mgmt_credit_set_deduction(p_staff_id uuid, p_month date, p_kind text, p_amount numeric, p_reason text, p_key uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  today date := (now() at time zone 'Asia/Karachi')::date;
  cached jsonb; op public.mgmt_credit_openings; v_cur numeric; v_delta numeric; v_date date; v_id uuid; res jsonb;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if not public.has_perm('mgmt.credit_manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  cached := public.mgmt_idem_get(p_key, 'credit_deduction');
  if cached is not null then return cached; end if;
  if p_kind not in ('salary_deduction', 'generic_deduction') then raise exception 'unknown deduction type'; end if;
  if p_month is null or p_month <> date_trunc('month', p_month)::date then raise exception 'month must be the first day of a month'; end if;
  if p_month > date_trunc('month', today)::date then raise exception 'that month has not started yet'; end if;
  if p_amount is null or p_amount < 0 or p_amount > 1000000000 or p_amount <> round(p_amount, 2) then raise exception 'deduction must be 0 or more, with at most 2 decimals'; end if;
  if v_reason is not null and length(v_reason) > 200 then raise exception 'reason is too long'; end if;
  if not exists (select 1 from public.staff where id = p_staff_id) then raise exception 'unknown staff member'; end if;

  select coalesce(-sum(amount), 0) into v_cur from public.mgmt_credit_entries
    where staff_id = p_staff_id and kind = p_kind and book_date >= p_month and book_date < (p_month + interval '1 month')::date;
  v_delta := p_amount - v_cur;
  if v_delta = 0 then
    res := jsonb_build_object('unchanged', true, 'total', v_cur);
    perform public.mgmt_idem_put(p_key, 'credit_deduction', res);
    return res;
  end if;
  if v_cur <> 0 and (v_reason is null or length(v_reason) < 3) then raise exception 'a reason is required to change a deduction'; end if;
  v_date := least(today, ((p_month + interval '1 month')::date - 1));
  select * into op from public.mgmt_credit_openings where staff_id = p_staff_id order by seq desc limit 1;
  if op.id is not null and v_date < op.effective_month then raise exception 'that month is before this person''s opening balance month'; end if;

  insert into public.mgmt_credit_entries (staff_id, entry_date, kind, amount, description, source, reason, created_by)
    values (p_staff_id, v_date, p_kind, -v_delta,
            case p_kind when 'salary_deduction' then 'Salary deduction' else 'Less generic' end, 'manual', v_reason, auth.uid())
    returning id into v_id;
  perform public.log_activity('mgmt.credit_deduction_set', 'mgmt_credit_entries', v_id::text,
    jsonb_build_object('staff_id', p_staff_id, 'month', p_month, 'kind', p_kind, 'total', v_cur),
    jsonb_build_object('total', p_amount), v_reason);
  res := jsonb_build_object('id', v_id, 'total', p_amount);
  perform public.mgmt_idem_put(p_key, 'credit_deduction', res);
  return res;
end $$;

create or replace function public.mgmt_credit_set_opening(p_staff_id uuid, p_month date, p_amount numeric, p_reason text, p_key uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  today date := (now() at time zone 'Asia/Karachi')::date;
  cached jsonb; old_o public.mgmt_credit_openings; v_id uuid; res jsonb;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if not public.has_perm('mgmt.openings') then raise exception 'not allowed' using errcode = '42501'; end if;
  cached := public.mgmt_idem_get(p_key, 'credit_opening');
  if cached is not null then return cached; end if;
  if p_month is null or p_month <> date_trunc('month', p_month)::date then raise exception 'month must be the first day of a month'; end if;
  if p_month > date_trunc('month', today)::date or p_month < date '2000-01-01' then raise exception 'opening month cannot be in the future'; end if;
  if p_amount is null or abs(p_amount) > 1000000000 or p_amount <> round(p_amount, 2) then raise exception 'amount is out of range or has more than 2 decimals'; end if;
  if length(v_reason) not between 3 and 200 then raise exception 'a reason of 3 to 200 characters is required'; end if;
  if not exists (select 1 from public.staff where id = p_staff_id) then raise exception 'unknown staff member'; end if;
  if exists (select 1 from public.mgmt_credit_entries where staff_id = p_staff_id and book_date < p_month) then
    raise exception 'this person already has entries before that month';
  end if;
  select * into old_o from public.mgmt_credit_openings where staff_id = p_staff_id order by seq desc limit 1;

  insert into public.mgmt_credit_openings (staff_id, effective_month, amount, reason, set_by)
    values (p_staff_id, p_month, p_amount, v_reason, auth.uid()) returning id into v_id;
  perform public.log_activity('mgmt.credit_opening_set', 'mgmt_credit_openings', v_id::text,
    case when old_o.id is null then null else jsonb_build_object('effective_month', old_o.effective_month, 'amount', old_o.amount) end,
    jsonb_build_object('staff_id', p_staff_id, 'effective_month', p_month, 'amount', p_amount), v_reason);
  res := jsonb_build_object('id', v_id);
  perform public.mgmt_idem_put(p_key, 'credit_opening', res);
  return res;
end $$;

create or replace function public.mgmt_credit_month(p_month date)
returns table (staff_id uuid, full_name text, staff_code text, sort_order int, active boolean,
               opening_month date, opening_amount numeric, prev_balance numeric, entries jsonb, entries_total numeric,
               salary_deduction numeric, generic_deduction numeric, net numeric)
language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  if not (public.has_perm('credit.view') or public.has_perm('mgmt.credit_manage')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_month is null or p_month <> date_trunc('month', p_month)::date then raise exception 'month must be the first day of a month'; end if;
  return query
  with op as (
    select distinct on (o.staff_id) o.staff_id, o.effective_month, o.amount
    from public.mgmt_credit_openings o order by o.staff_id, o.seq desc
  ), prior as (
    select e.staff_id, sum(e.amount) as amt from public.mgmt_credit_entries e where e.book_date < p_month group by e.staff_id
  ), cur as (
    select e.staff_id,
      coalesce(sum(e.amount) filter (where e.kind = 'entry'), 0) as entries_total,
      coalesce(-sum(e.amount) filter (where e.kind = 'salary_deduction'), 0) as sal,
      coalesce(-sum(e.amount) filter (where e.kind = 'generic_deduction'), 0) as gen,
      coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'entry_date', e.entry_date, 'description', e.description,
        'amount', e.amount, 'source', e.source, 'reverses_id', e.reverses_id, 'reversed_by', rv.id, 'reason', e.reason)
        order by e.entry_date, e.seq) filter (where e.kind = 'entry'), '[]'::jsonb) as entries
    from public.mgmt_credit_entries e
    left join public.mgmt_credit_entries rv on rv.reverses_id = e.id
    where e.book_date >= p_month and e.book_date < (p_month + interval '1 month')::date
    group by e.staff_id
  ), base as (
    select s.id as sid, s.full_name as fname, d.staff_code as scode, coalesce(d.sort_order, 999) as so, s.active as act,
      op.effective_month as om, op.amount as oa,
      case when op.staff_id is not null and p_month < op.effective_month then 0
           else coalesce(op.amount, 0) + coalesce(prior.amt, 0) end as prev,
      coalesce(cur.entries_total, 0) as et, coalesce(cur.sal, 0) as sal, coalesce(cur.gen, 0) as gen,
      coalesce(cur.entries, '[]'::jsonb) as ent, (cur.staff_id is not null) as has_rows
    from public.staff s
    left join public.mgmt_staff_details d on d.staff_id = s.id
    left join op on op.staff_id = s.id
    left join prior on prior.staff_id = s.id
    left join cur on cur.staff_id = s.id
  )
  select b.sid, b.fname, b.scode, b.so, b.act, b.om, b.oa, b.prev, b.ent, b.et, b.sal, b.gen,
         b.prev + b.et - b.sal - b.gen
  from base b
  where b.act or b.has_rows or b.prev <> 0 or (b.prev + b.et - b.sal - b.gen) <> 0
  order by b.so, b.fname, b.sid;
end $$;

create or replace function public.mgmt_credit_prev(p_month date, p_staff uuid) returns numeric
language sql stable security definer set search_path = public, pg_temp as $$
  select case when o.id is not null and p_month < o.effective_month then 0
              else coalesce(o.amount, 0) + coalesce((select sum(e.amount) from public.mgmt_credit_entries e
                                                     where e.staff_id = p_staff and e.book_date < p_month), 0) end
  from (select 1) one
  left join lateral (select id, effective_month, amount from public.mgmt_credit_openings
                     where staff_id = p_staff order by seq desc limit 1) o on true
$$;

create or replace function public.mgmt_advance_for(p_month date, p_staff uuid) returns numeric
language sql stable security definer set search_path = public, pg_temp as $$
  select public.mgmt_credit_prev(p_month, p_staff)
       + coalesce((select sum(amount) from public.mgmt_credit_entries
                   where staff_id = p_staff and kind = 'entry' and book_date >= p_month and book_date < (p_month + interval '1 month')::date), 0)
$$;

create or replace function public.mgmt_post_deduction(p_month date, p_staff uuid, p_kind text, p_total numeric, p_reason text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare
  today date := (now() at time zone 'Asia/Karachi')::date;
  v_cur numeric; v_delta numeric; v_date date; v_id uuid; op public.mgmt_credit_openings;
begin
  select coalesce(-sum(amount), 0) into v_cur from public.mgmt_credit_entries
    where staff_id = p_staff and kind = p_kind and book_date >= p_month and book_date < (p_month + interval '1 month')::date;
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

create or replace function public.mgmt_salary_month(p_month date)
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
    from public.mgmt_credit_entries e where e.book_date >= p_month and e.book_date < (p_month + interval '1 month')::date group by e.staff_id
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

-- ───────── filing takes the month ─────────
drop function public.mgmt_inbox_file(uuid, text, uuid, uuid, uuid, text, text, uuid, date, numeric);

create function public.mgmt_inbox_file(p_line_id uuid, p_target text, p_staff_id uuid, p_ledger uuid, p_category uuid, p_shift text,
                                       p_description text, p_key uuid, p_date date default null, p_amount numeric default null,
                                       p_salary_month date default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  today date := (now() at time zone 'Asia/Karachi')::date;
  cached jsonb; ln record; op public.mgmt_credit_openings; lg public.mgmt_ledgers; ct public.mgmt_ledger_categories;
  v_desc text; v_shift text := nullif(trim(coalesce(p_shift, '')), ''); v_entry uuid; v_filing uuid; res jsonb; v_date date; v_amount numeric; v_month date;
begin
  if not (public.has_perm('mgmt.inbox_file') and public.has_perm('credit.view')) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_target not in ('credit', 'ledger') then raise exception 'pick where this line goes'; end if;
  if p_target = 'credit' and not public.has_perm('mgmt.credit_manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_target = 'ledger' and not public.has_perm('mgmt.ledgers') then raise exception 'not allowed' using errcode = '42501'; end if;
  cached := public.mgmt_idem_get(p_key, 'inbox_file');
  if cached is not null then return cached; end if;
  perform pg_advisory_xact_lock(hashtextextended('mgmt_inbox:' || coalesce(p_line_id::text, ''), 0));

  select * into ln from public.mgmt_inbox_lines() x where x.line_id = p_line_id;
  if not found then raise exception 'unknown line'; end if;
  if ln.state = 'filed' then raise exception 'this line is already filed'; end if;
  if ln.state = 'dismissed' then raise exception 'this line was dismissed: reopen it first'; end if;
  if ln.removed then raise exception 'Closing has since removed this line: dismiss it instead'; end if;
  if ln.amount = 0 then raise exception 'this line has no amount'; end if;
  -- The owner may correct the date and the amount of the entry that is made. The filing itself still records what Closing said
  -- (ln.business_date / ln.amount), so "changed after filing" keeps comparing Closing with Closing.
  v_date := coalesce(p_date, ln.business_date);
  v_amount := coalesce(p_amount, ln.amount);
  if v_amount = 0 then raise exception 'the amount cannot be zero'; end if;
  if v_date > today or v_date < date '2000-01-01' then raise exception 'the date is out of range'; end if;
  v_desc := left(coalesce(nullif(trim(coalesce(p_description, '')), ''), nullif(trim(ln.label), ''), 'Closing credit'), 200);

  if p_target = 'credit' then
    if not exists (select 1 from public.staff where id = p_staff_id) then raise exception 'pick a person'; end if;
    select * into op from public.mgmt_credit_openings where staff_id = p_staff_id order by seq desc limit 1;
    -- The chosen month, not the date, decides which salary recovers this credit. Default: the current month.
    v_month := coalesce(p_salary_month, date_trunc('month', today)::date);
    if v_month not in (date_trunc('month', today)::date, (date_trunc('month', today) - interval '1 month')::date) then
      raise exception 'pick the current or last month';
    end if;
    -- "for share" waits for a month close that is running, so nothing slips in behind it
    perform 1 from public.mgmt_sheets where month = v_month and kind = 'salary' for share;
    if exists (select 1 from public.mgmt_sheets where month = v_month and kind = 'salary' and closed_at is not null) then
      raise exception 'that month''s salary is closed';
    end if;
    if op.id is not null and v_date < op.effective_month then raise exception 'the line''s date is before this person''s opening balance month'; end if;
    if op.id is not null and v_month < op.effective_month then raise exception 'that month is before this person''s opening balance month'; end if;
    insert into public.mgmt_credit_entries (staff_id, entry_date, salary_month, kind, amount, description, source, created_by)
      values (p_staff_id, v_date, v_month, 'entry', v_amount, v_desc, 'closing_inbox', auth.uid()) returning id into v_entry;
    insert into public.mgmt_credit_filings (line_id, action, business_date, amount, label, target_kind, staff_id, credit_entry_id, created_by)
      values (p_line_id, 'filed', ln.business_date, ln.amount, ln.label, 'credit', p_staff_id, v_entry, auth.uid()) returning id into v_filing;
  else
    select * into lg from public.mgmt_ledgers where id = p_ledger;
    if not found then raise exception 'pick a ledger'; end if;
    select * into ct from public.mgmt_ledger_categories where id = p_category and ledger_id = p_ledger;
    if not found then raise exception 'that category does not belong to this ledger'; end if;
    if ct.retired_at is not null then raise exception 'that category is retired'; end if;
    if v_amount < 0 then raise exception 'a negative line can only go to staff credit, or be dismissed'; end if;
    if lg.has_shift then
      if v_shift is null then raise exception 'pick a shift'; end if;
      if v_shift not in ('Morning', 'Evening', 'Night', 'Both', 'Off') then raise exception 'unknown shift'; end if;
    elsif v_shift is not null then raise exception 'this ledger has no shifts';
    end if;
    insert into public.mgmt_ledger_entries (ledger_id, category_id, entry_date, shift, description, amount, effect, source, created_by)
      values (p_ledger, p_category, v_date, v_shift, v_desc, v_amount, ct.direction, 'closing_inbox', auth.uid()) returning id into v_entry;
    insert into public.mgmt_credit_filings (line_id, action, business_date, amount, label, target_kind, ledger_id, category_id, ledger_entry_id, created_by)
      values (p_line_id, 'filed', ln.business_date, ln.amount, ln.label, 'ledger', p_ledger, p_category, v_entry, auth.uid()) returning id into v_filing;
  end if;

  perform public.log_activity('mgmt.inbox_filed', 'mgmt_credit_filings', v_filing::text, null,
    jsonb_build_object('line_id', p_line_id, 'target', p_target, 'business_date', v_date, 'amount', v_amount, 'salary_month', v_month, 'closing_date', ln.business_date, 'closing_amount', ln.amount, 'entry_id', v_entry), null);
  res := jsonb_build_object('filing_id', v_filing, 'entry_id', v_entry, 'target', p_target);
  perform public.mgmt_idem_put(p_key, 'inbox_file', res);
  return res;
end $$;

revoke all on function public.mgmt_inbox_file(uuid, text, uuid, uuid, uuid, text, text, uuid, date, numeric, date) from public, anon, authenticated;
grant execute on function public.mgmt_inbox_file(uuid, text, uuid, uuid, uuid, text, text, uuid, date, numeric, date) to authenticated;
