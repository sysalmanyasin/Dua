-- AGICO portal status: people who may see AGICO claims (agico.view) may read it. Nobody writes it from the app.
grant select on public.agico_portal_status to authenticated;
drop policy if exists agico_portal_status_read on public.agico_portal_status;
create policy agico_portal_status_read on public.agico_portal_status
  for select to authenticated using ((select public.has_perm('agico.view')));
