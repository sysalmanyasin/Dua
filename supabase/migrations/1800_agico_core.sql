-- AGICO Claims: claims, the e-mails they came from, attached documents and field history.
-- Screens read under RLS (agico.view). E-mails are saved only by the server (agico_ingest_email); people correct with agico_claim_correct.

insert into public.permissions (key, description) values
 ('agico.view', 'See AGICO claims, including patient details and CNICs'),
 ('agico.edit', 'Correct AGICO claims and change their status');

create table public.agico_claims (
  id uuid primary key default gen_random_uuid(),
  claim_no text not null unique check (claim_no ~ '^\d{6}HI\d{6}$'),
  claim_date date not null,
  amount numeric(14,2) check (amount >= 0),
  status text not null default 'approved' check (status in ('approved', 'billed', 'paid', 'rejected')),
  folio text,
  employee_name text,
  patient_name text,
  employee_cnic text check (employee_cnic ~ '^\d{5}-\d{7}-\d$'),
  patient_cnic text check (patient_cnic ~ '^\d{5}-\d{7}-\d$'),
  warnings text[] not null default '{}',
  corrected text[] not null default '{}', -- fields a person fixed; automation never overwrites them
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.agico_claims enable row level security;
create index agico_claims_date_idx on public.agico_claims (claim_date desc);

create table public.agico_emails (
  message_id text primary key,
  claim_id uuid references public.agico_claims(id),
  sender text not null,
  subject text not null default '',
  sent_at timestamptz not null,
  kind text not null check (kind in ('approval', 'enhancement', 'gop', 'reply', 'unknown', 'failed')),
  extracted jsonb not null default '{}',
  status text not null check (status in ('processed', 'review', 'ignored', 'failed')),
  error text,
  attempts int not null default 1,
  created_at timestamptz not null default now()
);
alter table public.agico_emails enable row level security;
create index agico_emails_claim_idx on public.agico_emails (claim_id, sent_at);

create table public.agico_documents (
  id uuid primary key default gen_random_uuid(),
  message_id text not null references public.agico_emails(message_id),
  file_name text not null,
  mime_type text,
  storage_path text,
  created_at timestamptz not null default now(),
  unique (message_id, file_name)
);
alter table public.agico_documents enable row level security;

create table public.agico_revisions (
  id bigint generated always as identity primary key,
  claim_id uuid not null references public.agico_claims(id),
  message_id text references public.agico_emails(message_id),
  field text not null,
  old_value text,
  new_value text,
  reason text,
  changed_by uuid references auth.users(id),
  changed_at timestamptz not null default now()
);
alter table public.agico_revisions enable row level security;
create index agico_revisions_claim_idx on public.agico_revisions (claim_id);
create index agico_revisions_message_idx on public.agico_revisions (message_id);
create index agico_revisions_user_idx on public.agico_revisions (changed_by);

do $$
declare t text;
begin
  foreach t in array array['agico_claims', 'agico_emails', 'agico_documents', 'agico_revisions'] loop
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.has_perm(''agico.view'')))', t || '_read', t);
  end loop;
end $$;

-- Saves one e-mail and rebuilds its claim from all of that claim's e-mails, so order and repeats do not matter.
-- p: { message_id, sender, subject, sent_at, kind, error?, documents?: [{file_name, mime_type, storage_path}],
--      extracted: { claimNo, total, added, previous (paisa), folio, employee, patient, employeeCnic, patientCnic } }
create function public.agico_ingest_email(p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_msg text := p ->> 'message_id';
  v_kind text := p ->> 'kind';
  v_x jsonb := coalesce(p -> 'extracted', '{}');
  v_no text := v_x ->> 'claimNo';
  v_old public.agico_claims;
  v_new public.agico_claims;
  v_status text;
  v_prior text;
  v_id uuid;
  f text;
begin
  if lower(coalesce(p ->> 'sender', '')) !~ '^[^@\s<>]+@agico\.com\.pk$' then
    raise exception 'sender is not AGICO' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('agico:' || coalesce(v_no, v_msg)));

  select status, claim_id into v_prior, v_id from public.agico_emails where message_id = v_msg for update;
  if v_prior in ('processed', 'ignored') then return v_id; end if;

  v_status := case
    when v_kind = 'failed' then 'failed'
    when v_kind = 'reply' then 'ignored'
    when v_kind in ('approval', 'enhancement', 'gop') and v_no is not null then 'processed'
    else 'review' end;

  insert into public.agico_emails as e (message_id, sender, subject, sent_at, kind, extracted, status, error)
  values (v_msg, p ->> 'sender', coalesce(p ->> 'subject', ''), (p ->> 'sent_at')::timestamptz, v_kind, v_x, v_status, p ->> 'error')
  on conflict (message_id) do update set
    kind = excluded.kind, extracted = excluded.extracted, status = excluded.status, error = excluded.error,
    attempts = e.attempts + 1;

  insert into public.agico_documents (message_id, file_name, mime_type, storage_path)
  select v_msg, d ->> 'file_name', d ->> 'mime_type', d ->> 'storage_path'
  from jsonb_array_elements(coalesce(p -> 'documents', '[]')) d
  on conflict (message_id, file_name) do nothing;

  if v_status <> 'processed' then return null; end if;

  insert into public.agico_claims (claim_no, claim_date)
  values (v_no, ((p ->> 'sent_at')::timestamptz at time zone 'Asia/Karachi')::date)
  on conflict (claim_no) do nothing;
  select * into v_old from public.agico_claims where claim_no = v_no for update;
  update public.agico_emails set claim_id = v_old.id where message_id = v_msg;
  v_new := v_old;

  with mail as (
    select sent_at, message_id, kind, extracted x, (extracted ->> 'total')::numeric / 100 as total
    from public.agico_emails where claim_id = v_old.id and status = 'processed'
  ), money as (
    select *, lag(total) over (order by sent_at, message_id) as before from mail where total is not null
  )
  select
    (select min(sent_at at time zone 'Asia/Karachi')::date from mail),
    (select total from money order by sent_at desc, message_id desc limit 1),
    (select (array_agg(x ->> 'folio' order by sent_at desc) filter (where x ->> 'folio' is not null))[1] from mail),
    (select (array_agg(x ->> 'employee' order by sent_at desc) filter (where x ->> 'employee' is not null))[1] from mail),
    (select (array_agg(x ->> 'patient' order by sent_at desc) filter (where x ->> 'patient' is not null))[1] from mail),
    (select (array_agg(x ->> 'employeeCnic' order by sent_at desc) filter (where x ->> 'employeeCnic' is not null))[1] from mail),
    (select (array_agg(x ->> 'patientCnic' order by sent_at desc) filter (where x ->> 'patientCnic' is not null))[1] from mail),
    array(
      select distinct w from money m cross join lateral (values
        (case when m.kind = 'enhancement' and (m.x ->> 'previous')::numeric + (m.x ->> 'added')::numeric <> (m.x ->> 'total')::numeric
              then 'enhancement_does_not_add_up' end),
        (case when m.kind = 'enhancement' and m.before is null then 'original_approval_missing' end),
        (case when m.kind = 'enhancement' and (m.x ->> 'previous')::numeric / 100 <> m.before then 'previous_amount_differs' end),
        (case when m.kind <> 'enhancement' and m.total <> m.before then 'two_different_approvals' end)
      ) as c(w) where w is not null order by w)
  into v_new.claim_date, v_new.amount, v_new.folio, v_new.employee_name, v_new.patient_name,
       v_new.employee_cnic, v_new.patient_cnic, v_new.warnings;

  foreach f in array array['amount', 'folio', 'employee_name', 'patient_name', 'employee_cnic', 'patient_cnic'] loop
    if f = any (v_old.corrected) then
      v_new := jsonb_populate_record(v_new, jsonb_build_object(f, to_jsonb(v_old) -> f));
    elsif (to_jsonb(v_old) ->> f) is distinct from (to_jsonb(v_new) ->> f) then
      insert into public.agico_revisions (claim_id, message_id, field, old_value, new_value)
      values (v_old.id, v_msg, f, to_jsonb(v_old) ->> f, to_jsonb(v_new) ->> f);
    end if;
  end loop;

  update public.agico_claims set
    claim_date = v_new.claim_date, amount = v_new.amount, folio = v_new.folio,
    employee_name = v_new.employee_name, patient_name = v_new.patient_name,
    employee_cnic = v_new.employee_cnic, patient_cnic = v_new.patient_cnic,
    warnings = v_new.warnings, updated_at = now()
  where id = v_old.id;
  return v_old.id;
end $$;

create function public.agico_claim_correct(p_claim uuid, p_changes jsonb, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_old public.agico_claims;
  v_new public.agico_claims;
  f text;
begin
  if not public.has_perm('agico.edit') then raise exception 'not allowed' using errcode = '42501'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'a reason is required' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_object_keys(p_changes) k where k <> all
      (array['status', 'amount', 'folio', 'employee_name', 'patient_name', 'employee_cnic', 'patient_cnic'])) then
    raise exception 'that field cannot be changed' using errcode = '22023';
  end if;
  select * into v_old from public.agico_claims where id = p_claim for update;
  if not found then raise exception 'claim not found' using errcode = '22023'; end if;
  v_new := jsonb_populate_record(v_old, p_changes);

  for f in select jsonb_object_keys(p_changes) loop
    if (to_jsonb(v_old) ->> f) is distinct from (to_jsonb(v_new) ->> f) then
      insert into public.agico_revisions (claim_id, field, old_value, new_value, reason, changed_by)
      values (p_claim, f, to_jsonb(v_old) ->> f, to_jsonb(v_new) ->> f, p_reason, auth.uid());
      if not f = any (v_new.corrected) then v_new.corrected := v_new.corrected || f; end if;
    end if;
  end loop;

  update public.agico_claims set
    status = v_new.status, amount = v_new.amount, folio = v_new.folio,
    employee_name = v_new.employee_name, patient_name = v_new.patient_name,
    employee_cnic = v_new.employee_cnic, patient_cnic = v_new.patient_cnic,
    corrected = v_new.corrected, updated_at = now()
  where id = p_claim;
  -- ids and field names only: no CNICs or names in the general log
  perform public.log_activity('agico.claim_corrected', 'agico_claims', p_claim::text, null,
    jsonb_build_object('fields', (select jsonb_agg(k) from jsonb_object_keys(p_changes) k)), p_reason);
end $$;

revoke all on function public.agico_ingest_email(jsonb), public.agico_claim_correct(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.agico_ingest_email(jsonb) to service_role;
grant execute on function public.agico_claim_correct(uuid, jsonb, text) to authenticated;
