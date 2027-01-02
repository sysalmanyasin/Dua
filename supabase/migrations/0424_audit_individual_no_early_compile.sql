-- 0424_audit_individual_no_early_compile: an Individual round is compiled only after its count is submitted.
-- It has one counter, so compiling before submit (even with "allow missing") counted every item as zero and left the assignment
-- open: the person could neither submit it nor start another. Submit and Force Submit call the core after marking the assignment
-- submitted, so they are unchanged. Team rounds are unchanged.
create or replace function public.audit_compile_round(p_round uuid, p_allow_missing boolean default false, p_expected_version int default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.audit_require('audit.compile');
  -- lock the round first, so a reopen cannot slip in between this check and the compile
  perform 1 from public.audit_rounds where id = p_round for update;
  if exists (select 1 from public.audit_rounds r join public.audit_engagements e on e.id = r.engagement_id
             where r.id = p_round and r.state <> 'final' and e.scope_type = 'individual'
               and (exists (select 1 from public.audit_assignments a where a.round_id = r.id and a.status in ('assigned', 'counting'))
                    or not exists (select 1 from public.audit_assignments a where a.round_id = r.id and a.status = 'submitted'))) then
    raise exception 'the Individual Audit has not been submitted' using errcode = '55000', hint = 'individual_not_submitted';
  end if;
  return public.audit_compile_round_core(p_round, p_allow_missing, p_expected_version);
end $$;

revoke all on function public.audit_compile_round(uuid, boolean, int) from public, anon, authenticated;
grant execute on function public.audit_compile_round(uuid, boolean, int) to authenticated;
