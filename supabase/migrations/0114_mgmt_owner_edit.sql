-- 0114_mgmt_owner_edit: the owner may edit a saved ledger or staff credit entry in place (owner decision, 4 Dec 2026; changes
-- MGR-12 for these two tables). The old and new values, who and when go to activity_log. Rows are still never deleted, reversals and
-- reversed entries are never edited (the pair must keep cancelling), and nobody else can update a row.

-- Replaces the append-only trigger on the two entry tables. An update passes only while an owner edit function has set the flag,
-- and never changes what identifies the row.
create function public.mgmt_entries_guard() returns trigger language plpgsql set search_path = public as $$
declare fixed text[] := array['id', 'seq', 'ledger_id', 'staff_id', 'kind', 'source', 'reverses_id', 'reason', 'created_by', 'created_at'];
begin
  if tg_op = 'UPDATE' and current_setting('mgmt.owner_edit', true) = 'on'
     and (select bool_and((to_jsonb(old) -> k) is not distinct from (to_jsonb(new) -> k)) from unnest(fixed) k) then
    return new;
  end if;
  raise exception '% is append-only: add a reversal or a new row instead', tg_table_name;
end $$;

drop trigger mgmt_ledger_entries_append_only on public.mgmt_ledger_entries;
create trigger mgmt_ledger_entries_guard before update or delete on public.mgmt_ledger_entries
  for each row execute function public.mgmt_entries_guard();
drop trigger mgmt_credit_entries_append_only on public.mgmt_credit_entries;
create trigger mgmt_credit_entries_guard before update or delete on public.mgmt_credit_entries
  for each row execute function public.mgmt_entries_guard();

-- The owner, signed in with the second factor. A role check, not a permission key, so it cannot be granted to anyone else.
create function public.mgmt_is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.role_template = 'admin' and p.disabled_at is null
                 and (p.expires_at is null or p.expires_at > now()) and coalesce(auth.jwt() ->> 'aal', '') = 'aal2')
$$;

create function public.mgmt_ledger_edit(p_entry_id uuid, p_category uuid, p_date date, p_shift text, p_description text, p_amount numeric, p_key uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Asia/Karachi')::date;
  cached jsonb; e public.mgmt_ledger_entries; l public.mgmt_ledgers; c public.mgmt_ledger_categories; res jsonb; v_effect smallint;
  v_desc text := trim(coalesce(p_description, '')); v_shift text := nullif(trim(coalesce(p_shift, '')), '');
begin
  if not public.mgmt_is_owner() then raise exception 'only the owner can edit an entry' using errcode = '42501'; end if;
  cached := public.mgmt_idem_get(p_key, 'ledger_edit');
  if cached is not null then return cached; end if;
  select * into e from public.mgmt_ledger_entries where id = p_entry_id for update;
  if not found then raise exception 'unknown entry'; end if;
  if e.reverses_id is not null or exists (select 1 from public.mgmt_ledger_entries where reverses_id = e.id) then
    raise exception 'a reversal or a reversed entry cannot be edited';
  end if;
  select * into l from public.mgmt_ledgers where id = e.ledger_id;
  select * into c from public.mgmt_ledger_categories where id = p_category and ledger_id = e.ledger_id;
  if not found then raise exception 'that category does not belong to this ledger'; end if;
  if c.retired_at is not null and c.id <> e.category_id then raise exception 'that category is retired'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'enter an amount above zero'; end if;
  if p_amount > 1000000000 or p_amount <> round(p_amount, 2) then raise exception 'amount is out of range or has more than 2 decimals'; end if;
  if p_date is null or p_date > today or p_date < date '2000-01-01' then raise exception 'date cannot be in the future'; end if;
  if length(v_desc) > 200 then raise exception 'description is too long'; end if;
  if l.has_shift then
    if v_shift is null then raise exception 'pick a shift'; end if;
    if v_shift not in ('Morning', 'Evening', 'Night', 'Both', 'Off') then raise exception 'unknown shift'; end if;
  elsif v_shift is not null then raise exception 'this ledger has no shifts';
  end if;
  v_effect := case when c.id = e.category_id then e.effect else c.direction end;

  perform set_config('mgmt.owner_edit', 'on', true);
  update public.mgmt_ledger_entries
    set category_id = c.id, entry_date = p_date, shift = v_shift, description = v_desc, amount = p_amount, effect = v_effect
    where id = e.id;
  perform set_config('mgmt.owner_edit', 'off', true);
  perform public.log_activity('mgmt.ledger_edited', 'mgmt_ledger_entries', e.id::text,
    jsonb_build_object('category_id', e.category_id, 'entry_date', e.entry_date, 'shift', e.shift, 'description', e.description, 'amount', e.amount, 'effect', e.effect),
    jsonb_build_object('category_id', c.id, 'entry_date', p_date, 'shift', v_shift, 'description', v_desc, 'amount', p_amount, 'effect', v_effect), null);
  res := jsonb_build_object('id', e.id);
  perform public.mgmt_idem_put(p_key, 'ledger_edit', res);
  return res;
end $$;

-- Only dated entries: the two monthly deductions are changed with their own "Set" buttons.
create function public.mgmt_credit_edit(p_entry_id uuid, p_date date, p_description text, p_amount numeric, p_key uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Asia/Karachi')::date;
  cached jsonb; e public.mgmt_credit_entries; op public.mgmt_credit_openings; res jsonb;
  v_desc text := trim(coalesce(p_description, ''));
begin
  if not public.mgmt_is_owner() then raise exception 'only the owner can edit an entry' using errcode = '42501'; end if;
  cached := public.mgmt_idem_get(p_key, 'credit_edit');
  if cached is not null then return cached; end if;
  select * into e from public.mgmt_credit_entries where id = p_entry_id for update;
  if not found then raise exception 'unknown entry'; end if;
  if e.kind <> 'entry' then raise exception 'change a deduction with its Set button'; end if;
  if e.reverses_id is not null or exists (select 1 from public.mgmt_credit_entries where reverses_id = e.id) then
    raise exception 'a reversal or a reversed entry cannot be edited';
  end if;
  if p_amount is null or p_amount = 0 then raise exception 'enter an amount (negative for a repayment)'; end if;
  if abs(p_amount) > 1000000000 or p_amount <> round(p_amount, 2) then raise exception 'amount is out of range or has more than 2 decimals'; end if;
  if p_date is null or p_date > today or p_date < date '2000-01-01' then raise exception 'date cannot be in the future'; end if;
  if length(v_desc) > 200 then raise exception 'description is too long'; end if;
  select * into op from public.mgmt_credit_openings where staff_id = e.staff_id order by seq desc limit 1;
  if op.id is not null and p_date < op.effective_month then raise exception 'date is before this person''s opening balance month'; end if;

  perform set_config('mgmt.owner_edit', 'on', true);
  update public.mgmt_credit_entries set entry_date = p_date, description = v_desc, amount = p_amount where id = e.id;
  perform set_config('mgmt.owner_edit', 'off', true);
  perform public.log_activity('mgmt.credit_edited', 'mgmt_credit_entries', e.id::text,
    jsonb_build_object('staff_id', e.staff_id, 'entry_date', e.entry_date, 'description', e.description, 'amount', e.amount),
    jsonb_build_object('staff_id', e.staff_id, 'entry_date', p_date, 'description', v_desc, 'amount', p_amount), null);
  res := jsonb_build_object('id', e.id);
  perform public.mgmt_idem_put(p_key, 'credit_edit', res);
  return res;
end $$;

-- The Credit Inbox names the ledger category the entry has NOW (an edit may have changed it). Otherwise as in 0108.
create or replace function public.mgmt_inbox_lines(p_state text default null)
returns table (line_id uuid, business_date date, slot_kind text, slot_seq int, kind text, label text, amount numeric,
               closing_id uuid, revision int, submitted_at timestamptz, changed_after_first boolean, removed boolean, account_id uuid,
               state text, filing_id uuid, filed_at timestamptz, target_kind text, staff_id uuid, ledger_id uuid, category_id uuid,
               credit_entry_id uuid, ledger_entry_id uuid, target_label text, filed_amount numeric, filed_label text,
               changed_after_filing boolean, entry_reversed boolean, reason text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not (public.has_perm('mgmt.inbox_file') and public.has_perm('credit.view')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_state is not null and p_state not in ('unfiled', 'filed', 'dismissed') then raise exception 'unknown state'; end if;
  return query
  with feed as (select * from public.closing_credit_feed()),
  lastf as (select distinct on (x.line_id) x.* from public.mgmt_credit_filings x order by x.line_id, x.seq desc),
  joined as (
    select f.line_id, f.business_date, f.slot_kind, f.slot_seq, f.kind, f.label, f.amount, f.closing_id, f.revision, f.submitted_at,
           f.changed_after_first, f.removed, f.account_id,
           l.id as filing_id, l.action, l.created_at as filed_at, l.target_kind, l.staff_id, l.ledger_id, l.category_id,
           l.credit_entry_id, l.ledger_entry_id, l.amount as snap_amount, l.label as snap_label, l.reason,
           (case l.target_kind
              when 'credit' then exists (select 1 from public.mgmt_credit_entries r where r.reverses_id = l.credit_entry_id)
              when 'ledger' then exists (select 1 from public.mgmt_ledger_entries r where r.reverses_id = l.ledger_entry_id)
              else false end) as reversed
    from feed f left join lastf l on l.line_id = f.line_id
  ),
  st as (
    select j.*, (case when j.filing_id is null or j.action = 'reopened' then 'unfiled'
                      when j.action = 'dismissed' then 'dismissed'
                      when j.reversed then 'unfiled'
                      else 'filed' end) as cur
    from joined j
  )
  select s.line_id, s.business_date, s.slot_kind, s.slot_seq, s.kind, s.label, s.amount, s.closing_id, s.revision, s.submitted_at,
         s.changed_after_first, s.removed, s.account_id,
         s.cur, s.filing_id, s.filed_at,
         case when s.cur = 'filed' then s.target_kind end,
         case when s.cur = 'filed' then s.staff_id end, case when s.cur = 'filed' then s.ledger_id end, case when s.cur = 'filed' then s.category_id end,
         case when s.cur = 'filed' then s.credit_entry_id end, case when s.cur = 'filed' then s.ledger_entry_id end,
         case when s.cur = 'filed' and s.target_kind = 'credit' then 'Staff credit · ' || (select st2.full_name from public.staff st2 where st2.id = s.staff_id)
              when s.cur = 'filed' and s.target_kind = 'ledger' then (select lg.name || ' · ' || ct.name from public.mgmt_ledgers lg, public.mgmt_ledger_categories ct
                                                                       where lg.id = s.ledger_id
                                                                         and ct.id = (select le.category_id from public.mgmt_ledger_entries le where le.id = s.ledger_entry_id)) end,
         case when s.cur in ('filed', 'dismissed') then s.snap_amount end, case when s.cur in ('filed', 'dismissed') then s.snap_label end,
         (s.cur in ('filed', 'dismissed') and (s.amount <> s.snap_amount or s.removed or s.label is distinct from s.snap_label)),
         (s.action = 'filed' and s.reversed),
         case when s.cur = 'dismissed' then s.reason end
  from st s
  where p_state is null or s.cur = p_state
  order by s.business_date desc, s.slot_seq desc, s.kind, s.label, s.line_id;
end $$;

revoke all on function public.mgmt_entries_guard(), public.mgmt_is_owner(),
  public.mgmt_ledger_edit(uuid, uuid, date, text, text, numeric, uuid),
  public.mgmt_credit_edit(uuid, date, text, numeric, uuid) from public, anon, authenticated;
grant execute on function public.mgmt_ledger_edit(uuid, uuid, date, text, text, numeric, uuid),
  public.mgmt_credit_edit(uuid, date, text, numeric, uuid) to authenticated;
