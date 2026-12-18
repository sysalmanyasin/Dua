-- 1606: performance advisor fixes (KI-21). Behaviour does not change.
-- (1) Five read policies call auth.uid() once per row; wrapping it as (select auth.uid()) makes Postgres evaluate it once per query.
-- (2) payment_methods had two permissive SELECT policies, both evaluated on every read; they are merged into one with the same OR logic.
drop policy if exists staff_self_read on public.staff;
create policy staff_self_read on public.staff for select to authenticated
  using (id in (select p.staff_id from public.profiles p where p.user_id = (select auth.uid())) or public.has_perm('users.manage'));

drop policy if exists profiles_self_read on public.profiles;
create policy profiles_self_read on public.profiles for select to authenticated
  using (user_id = (select auth.uid()) or public.has_perm('users.manage'));

drop policy if exists user_permissions_read on public.user_permissions;
create policy user_permissions_read on public.user_permissions for select to authenticated
  using (user_id = (select auth.uid()) or public.has_perm('users.manage'));

drop policy if exists prefs_own_read on public.user_prefs;
create policy prefs_own_read on public.user_prefs for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists closings_read on public.closings;
create policy closings_read on public.closings for select to authenticated
  using (
    public.has_perm('closing.view_all') or public.has_perm('closing.review') or public.has_perm('closing.correct')
    or (public.has_perm('closing.enter_own') and (
      entered_by = (select auth.uid())
      or (status = 'draft' and supersedes_id is null and not is_opening)))
  );

drop policy if exists methods_admin_read on public.payment_methods;
drop policy if exists methods_read on public.payment_methods;
create policy methods_read on public.payment_methods for select to authenticated
  using (public.has_perm('settings.manage') or public.has_perm('sales.enter') or public.has_perm('sales.edit') or public.has_perm('sales.view_history'));
