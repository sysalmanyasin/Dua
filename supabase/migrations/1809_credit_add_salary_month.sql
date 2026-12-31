-- 1809: adding credit on the Staff Credit page takes the same salary month choice as the Credit Inbox (1808).
drop function public.mgmt_credit_add(uuid, date, text, numeric, uuid);

create function public.mgmt_credit_add(p_staff_id uuid, p_date date, p_description text, p_amount numeric, p_key uuid, p_salary_month date default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  today date := (now() at time zone 'Asia/Karachi')::date;
  cached jsonb; op public.mgmt_credit_openings; v_id uuid; res jsonb;
  v_desc text := trim(coalesce(p_description, ''));
begin
  if not public.has_perm('mgmt.credit_manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  cached := public.mgmt_idem_get(p_key, 'credit_add');
  if cached is not null then return cached; end if;
  if p_amount is null or p_amount = 0 then raise exception 'enter an amount (negative for a repayment)'; end if;
  if abs(p_amount) > 1000000000 or p_amount <> round(p_amount, 2) then raise exception 'amount is out of range or has more than 2 decimals'; end if;
  if p_date is null or p_date > today or p_date < date '2000-01-01' then raise exception 'date cannot be in the future'; end if;
  if length(v_desc) > 200 then raise exception 'description is too long'; end if;
  if not exists (select 1 from public.staff where id = p_staff_id) then raise exception 'unknown staff member'; end if;
  select * into op from public.mgmt_credit_openings where staff_id = p_staff_id order by seq desc limit 1;
  if op.id is not null and p_date < op.effective_month then raise exception 'date is before this person''s opening balance month'; end if;

  -- A chosen salary month decides which salary recovers the entry. Without one it counts by its date, as before.
  if p_salary_month is not null then
    if p_salary_month not in (date_trunc('month', today)::date, (date_trunc('month', today) - interval '1 month')::date) then
      raise exception 'pick the current or last month';
    end if;
    -- "for share" waits for a month close that is running, so nothing slips in behind it
    perform 1 from public.mgmt_sheets where month = p_salary_month and kind = 'salary' for share;
    if exists (select 1 from public.mgmt_sheets where month = p_salary_month and kind = 'salary' and closed_at is not null) then
      raise exception 'that month''s salary is closed';
    end if;
    if op.id is not null and p_salary_month < op.effective_month then raise exception 'that month is before this person''s opening balance month'; end if;
  end if;

  insert into public.mgmt_credit_entries (staff_id, entry_date, salary_month, kind, amount, description, source, created_by)
    values (p_staff_id, p_date, p_salary_month, 'entry', p_amount, v_desc, 'manual', auth.uid()) returning id into v_id;
  perform public.log_activity('mgmt.credit_added', 'mgmt_credit_entries', v_id::text, null,
    jsonb_build_object('staff_id', p_staff_id, 'entry_date', p_date, 'amount', p_amount, 'salary_month', p_salary_month), null);
  res := jsonb_build_object('id', v_id, 'entry_date', p_date);
  perform public.mgmt_idem_put(p_key, 'credit_add', res);
  return res;
end $$;
revoke all on function public.mgmt_credit_add(uuid, date, text, numeric, uuid, date) from public, anon, authenticated;
grant execute on function public.mgmt_credit_add(uuid, date, text, numeric, uuid, date) to authenticated;

-- Staff Credit needs the month list too, so it asks only for the staff-credit key (which the inbox needs for credit anyway).
create or replace function public.mgmt_inbox_months() returns table (month date, is_open boolean)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare cur date := date_trunc('month', now() at time zone 'Asia/Karachi')::date;
begin
  if not public.has_perm('mgmt.credit_manage') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select x.m, not exists (select 1 from public.mgmt_sheets s where s.month = x.m and s.kind = 'salary' and s.closed_at is not null)
    from (values (cur), ((cur - interval '1 month')::date)) x(m) order by x.m desc;
end $$;
