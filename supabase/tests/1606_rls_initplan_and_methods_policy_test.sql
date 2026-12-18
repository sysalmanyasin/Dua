-- Tests for 1606: the five read policies evaluate auth.uid() once per query, and payment_methods has a single SELECT policy.
\set ON_ERROR_STOP on
begin;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;
select pg_temp.ok(
  (select count(*) = 5 from pg_policies
    where schemaname = 'public' and cmd = 'SELECT'
      and policyname in ('staff_self_read', 'profiles_self_read', 'user_permissions_read', 'prefs_own_read', 'closings_read')
      and qual ~* 'select auth\.uid\(\)'
      and regexp_replace(qual, '\(\s*select auth\.uid\(\)[^)]*\)', '', 'gi') !~* 'auth\.uid\(\)'),
  'all five policies use (select auth.uid()) and no bare auth.uid() remains');
select pg_temp.ok((select count(*) = 1 from pg_policies where schemaname = 'public' and tablename = 'payment_methods' and cmd = 'SELECT'), 'payment_methods has one SELECT policy');
select pg_temp.ok((select count(*) = 0 from pg_policies where schemaname = 'public' and policyname = 'methods_admin_read'), 'methods_admin_read is gone');
select pg_temp.ok((select qual ~ 'settings.manage' and qual ~ 'sales.enter' and qual ~ 'sales.edit' and qual ~ 'sales.view_history'
                     from pg_policies where schemaname = 'public' and policyname = 'methods_read'), 'the merged policy keeps all four permissions');
rollback;
