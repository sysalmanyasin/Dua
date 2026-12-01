-- 1411: remove two permissions that nothing uses (access module review, 30 Nov 2026).
--
-- `reports.view` and `backup.run` were seeded in 0001 but no page, function, policy or Edge Function ever checked them.
-- They only appeared as switches on Users & Access that did nothing. No role preset, personal override or push rule used them.
-- Rows in role_permissions, user_permissions and app_push_rules that point at a permission are removed with it (on delete cascade).
-- Safe to run again.

delete from public.permissions where key in ('reports.view', 'backup.run');
