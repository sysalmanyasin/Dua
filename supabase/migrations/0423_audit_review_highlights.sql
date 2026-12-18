-- 0423_audit_review_highlights — per-reviewer "reviewed" marks for Individual rounds, and highlighted items shared by all reviewers.
--  * audit_round_reviews: one row per (round, reviewer). No timestamp and no version: once marked, the round stays off that
--    reviewer's list whatever happens to it later (recompile, reopen).
--  * audit_highlights: one row per highlighted round item, shared by everyone holding audit.review. Figures are not copied; they are
--    read from the newest compilation, so a recompile shows the new figures.
--  * Both tables are read through RLS and written only through the functions below, each of which requires audit.review.
--  * audit_pending_reviews(): submitted Individual rounds that compiled themselves and that the caller has not marked as reviewed.
--    "Compiled themselves" = a compilation was made in the same transaction as a submission (normal submit, 0412, or Force Submit,
--    0420), so their times are equal. A round only ever compiled by hand is left out.
--  * audit_can_see_results: a holder of audit.review may now also see the results of the Individual audits without being a member of
--    them, because the review list sends them there. Team audits are unchanged.
--  * No counting, compilation or stock function is touched.

create table public.audit_round_reviews (
  round_id uuid not null references public.audit_rounds (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (user_id, round_id)
);
create index audit_round_reviews_round on public.audit_round_reviews (round_id);

create table public.audit_highlights (
  round_item_id uuid primary key references public.audit_round_items (id) on delete cascade,
  round_id uuid not null references public.audit_rounds (id) on delete cascade
);
create index audit_highlights_round on public.audit_highlights (round_id);

alter table public.audit_round_reviews enable row level security;
alter table public.audit_highlights enable row level security;
revoke all on public.audit_round_reviews, public.audit_highlights from public, anon, authenticated;
grant select on public.audit_round_reviews, public.audit_highlights to authenticated;
create policy audit_round_reviews_read on public.audit_round_reviews for select to authenticated
  using (user_id = (select auth.uid()) and (select public.has_perm('audit.review')));
create policy audit_highlights_read on public.audit_highlights for select to authenticated
  using ((select public.has_perm('audit.review')));

create or replace function public.audit_can_see_results(p_engagement uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.audit_can_view(p_engagement)
      or ((public.has_perm('audit.review') or public.has_perm('audit.report'))
          and exists (select 1 from public.audit_members m where m.engagement_id = p_engagement and m.user_id = auth.uid()))
      or (public.has_perm('audit.review')
          and exists (select 1 from public.audit_engagements e where e.id = p_engagement and e.scope_type = 'individual'))
$$;

create function public.audit_pending_reviews()
returns table (person_id uuid, person_name text, engagement_id uuid, round_id uuid, round_label text, state text,
               started_at timestamptz, item_count int, variance_count int, variance_value numeric, template_name text, companies text[])
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.audit_require('audit.review');
  return query
  select a.auditor_id, coalesce(public.audit_person_name(a.auditor_id), 'Unknown'), e.id, r.id,
         public.audit_round_label(r.round_number, r.round_suffix), r.state, coalesce(a.started_at, a.created_at),
         k.item_count, k.variance_count, k.variance_value, a.template_name,
         (select coalesce(array_agg(distinct ri.company order by ri.company), '{}'::text[])
            from public.audit_round_items ri where ri.round_id = r.id)
  from public.audit_engagements e
  join public.audit_rounds r on r.engagement_id = e.id and r.state in ('compiled', 'final')
  join public.audit_assignments a on a.round_id = r.id and a.method = 'individual-self-pick' and a.status = 'submitted'
  join lateral (select c.item_count, c.variance_count, c.variance_value from public.audit_compilations c
                where c.round_id = r.id order by c.revision desc limit 1) k on true
  where e.scope_type = 'individual'
    and exists (select 1 from public.audit_compilations f
                join public.audit_submissions s on s.round_id = f.round_id and s.submitted_at = f.compiled_at
                where f.round_id = r.id)
    and not exists (select 1 from public.audit_round_reviews v where v.user_id = auth.uid() and v.round_id = r.id)
  order by coalesce(a.started_at, a.created_at) desc, r.id;
end $$;

create function public.audit_review_mark(p_round uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.audit_require('audit.review');
  if not exists (select 1 from public.audit_rounds r join public.audit_engagements e on e.id = r.engagement_id
                 where r.id = p_round and e.scope_type = 'individual' and r.state in ('compiled', 'final')) then
    raise exception 'round not found' using errcode = '22023', hint = 'round_not_found';
  end if;
  insert into public.audit_round_reviews (round_id, user_id) values (p_round, auth.uid()) on conflict do nothing;
end $$;

create function public.audit_highlight_set(p_item uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_round uuid; v_rows int;
begin
  perform public.audit_require('audit.review');
  if p_on then
    select ri.round_id into v_round from public.audit_round_items ri
      join public.audit_rounds r on r.id = ri.round_id
      join public.audit_engagements e on e.id = r.engagement_id
      where ri.id = p_item and e.scope_type = 'individual' and r.state in ('compiled', 'final');
    if v_round is null then raise exception 'item not found' using errcode = '22023', hint = 'item_not_found'; end if;
    insert into public.audit_highlights (round_item_id, round_id) values (p_item, v_round) on conflict do nothing;
  else
    delete from public.audit_highlights where round_item_id = p_item;
  end if;
  get diagnostics v_rows = row_count;
  if v_rows > 0 then
    perform public.log_activity(case when p_on then 'audit.highlighted' else 'audit.unhighlighted' end,
      'audit_round_items', p_item::text, null, null, null);
  end if;
end $$;

create function public.audit_highlights_active()
returns table (round_item_id uuid, round_label text, person_name text, code text, name text, variance numeric, variance_value numeric)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.audit_require('audit.review');
  return query
  select h.round_item_id, public.audit_round_label(r.round_number, r.round_suffix),
         coalesce(public.audit_person_name(w.auditor_id), 'Unknown'), w.code, w.name, w.variance, w.variance_value
  from public.audit_highlights h
  join public.audit_rounds r on r.id = h.round_id and r.state in ('compiled', 'final')
  join lateral (select c.id from public.audit_compilations c where c.round_id = r.id order by c.revision desc limit 1) k on true
  join public.audit_compiled_rows w on w.compilation_id = k.id and w.round_item_id = h.round_item_id
  where w.variance <> 0
  order by abs(w.variance_value) desc, w.name, h.round_item_id;
end $$;

revoke all on function public.audit_pending_reviews(), public.audit_review_mark(uuid), public.audit_highlight_set(uuid, boolean),
  public.audit_highlights_active() from public, anon, authenticated;
grant execute on function public.audit_pending_reviews(), public.audit_review_mark(uuid), public.audit_highlight_set(uuid, boolean),
  public.audit_highlights_active() to authenticated;
