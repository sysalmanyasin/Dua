-- Tests for 1102_workspace_sheets. All people, sheets and numbers here are invented.
\set ON_ERROR_STOP on
begin;
create function pg_temp.as_user(uid uuid, lvl text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', lvl, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;
create function pg_temp.fails(sql text, msg text, part text default null) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if part is not null and sqlerrm not like '%' || part || '%' and sqlstate <> part then raise exception 'FAIL (wrong error "%"): %', sqlerrm, msg; end if;
    raise notice 'pass (refused): %', msg; return;
  end;
  raise exception 'FAIL (was allowed): %', msg;
end $$;
create function pg_temp.u(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.s(n int) returns uuid language sql as $$ select ('10000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.d(n int) returns uuid language sql as $$ select ('d0000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.k(n int) returns uuid language sql as $$ select ('90000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.sh(n int) returns uuid language sql as $$ select ('a0000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- one operation envelope, and "apply one operation to document n, return its answer"
create function pg_temp.opn(n int, typ text, payload jsonb) returns jsonb language sql as $$
  select jsonb_build_object('operation_id', pg_temp.k(n), 'operation_type', typ, 'payload', payload) $$;
create function pg_temp.one(docn int, n int, typ text, payload jsonb) returns jsonb language sql as $$
  select public.workspace_apply_ops(pg_temp.d(docn), jsonb_build_array(pg_temp.opn(n, typ, payload))) -> 'results' -> 0 $$;
create function pg_temp.head(docn int) returns bigint language sql as $$ select head_version from public.workspace_documents where id = pg_temp.d(docn) $$;
-- set_cells on sheet shn of document docn, based on seq base
create function pg_temp.setc(docn int, n int, shn int, base bigint, cells jsonb) returns jsonb language sql as $$
  select pg_temp.one(docn, n, 'set_cells', jsonb_build_object('sheet_id', pg_temp.sh(shn), 'base_seq', base, 'cells', cells)) $$;
create function pg_temp.cell(docn int, shn int, r int, c int) returns jsonb language sql security definer as $$
  select to_jsonb(x) from (select value, formula, style_id, last_seq from public.workspace_cells where sheet_id = pg_temp.sh(shn) and row_id = r and col_id = c) x $$;
create function pg_temp.order_of(shn int, which text) returns int[] language sql security definer as $$
  select case when which = 'rows' then row_order else col_order end from public.workspace_sheets where id = pg_temp.sh(shn) $$;

-- Tests for 1113_workspace_formatting_and_freeze. All people, sheets and numbers here are invented.
create function pg_temp.sseq(shn int) returns bigint language sql security definer as $$ select structure_seq from public.workspace_sheets where id = pg_temp.sh(shn) $$;
-- status of one answer (what pg_temp.one / setc return), or of the i-th answer of a whole batch (what workspace_apply_ops returns)
create function pg_temp.status_of(res jsonb, i int default null) returns text language sql as $$
  select case when i is null then res ->> 'status' else res -> 'results' -> i ->> 'status' end $$;
create function pg_temp.kinds(docn int) returns text language sql security definer as $$
  select coalesce(string_agg(kind, ',' order by created_at, id), '') from public.workspace_conflicts where document_id = pg_temp.d(docn) $$;

-- Tests for 1113_workspace_formatting_and_freeze. All people, sheets and numbers here are invented.
-- people: 1 Alice (owner of the workbook) · 2 Bob (editor) · 3 Cara (viewer)
insert into auth.users(id, email) select pg_temp.u(n), n || '@t' from generate_series(1, 10) n;
select public.bootstrap_first_admin(pg_temp.u(10), 'owner', 'Test Owner');
insert into public.staff(id, full_name) values (pg_temp.s(1), 'Alice Author'), (pg_temp.s(2), 'Bob Editor'), (pg_temp.s(3), 'Cara Viewer');
insert into public.profiles(user_id, staff_id, username, role_template) select pg_temp.u(n), pg_temp.s(n), 'user' || n, 'junior' from generate_series(1, 3) n;
insert into public.user_permissions(user_id, perm_key, effect) values
 (pg_temp.u(1), 'workspace.use', 'grant'), (pg_temp.u(1), 'workspace.create', 'grant'), (pg_temp.u(2), 'workspace.use', 'grant'), (pg_temp.u(3), 'workspace.use', 'grant');
select pg_temp.as_user(pg_temp.u(1));
select public.workspace_create_document(pg_temp.d(1), 'workbook', 'Stock sheet', pg_temp.k(9001));
select public.workspace_member_set(pg_temp.d(1), pg_temp.s(2), 'editor', pg_temp.k(9002));
select public.workspace_member_set(pg_temp.d(1), pg_temp.s(3), 'viewer', pg_temp.k(9003));
select pg_temp.one(1, 1, 'add_sheet', jsonb_build_object('sheet_id', pg_temp.sh(1), 'name', 'Stock'));

-- ═════ 1. the style rules: the new keys ═════
reset role; -- the validator is an internal helper: checked as the database owner
select pg_temp.ok(public.workspace_style_valid('{"italic":true}') and public.workspace_style_valid('{"underline":true,"strike":false}')
  and public.workspace_style_valid('{"wrap":true}'), 'italic, underline, strike and wrap are accepted as true or false');
select pg_temp.ok(public.workspace_style_valid(jsonb_build_object('font', f)), 'the font ' || f || ' is accepted') from unnest(array['inter', 'carlito', 'caladea', 'cousine', 'plex-mono', 'comic-neue', 'naskh']) f;
select pg_temp.ok(not public.workspace_style_valid('{"font":"arial"}') and not public.workspace_style_valid('{"font":"Carlito"}') and not public.workspace_style_valid('{"font":5}')
  and not public.workspace_style_valid('{"font":null}') and not public.workspace_style_valid('{"font":""}'), 'a font that is not in the library is refused (any case, a number, null, empty)');
select pg_temp.ok(not public.workspace_style_valid('{"italic":"yes"}') and not public.workspace_style_valid('{"italic":1}') and not public.workspace_style_valid('{"wrap":null}')
  and not public.workspace_style_valid('{"underline":"true"}') and not public.workspace_style_valid('{"strike":[]}'), 'the on/off keys take true or false and nothing else');
select pg_temp.ok(not public.workspace_style_valid('{"shadow":true}') and not public.workspace_style_valid('{"fontsize":12}'), 'unknown keys are still refused');
select pg_temp.ok(public.workspace_style_valid('{"weight":"bold","size":14,"color":"#112233","bg":"#ffeecc","halign":"center","valign":"top","borders":{"top":"thin"},"numfmt":{"type":"percent","decimals":1}}'),
  'every style that was valid before is still valid');
select pg_temp.ok(public.workspace_style_valid('{"weight":"bold","italic":true,"underline":true,"strike":true,"wrap":true,"font":"carlito","size":12,"color":"#000000","bg":"#ffffff","halign":"left","valign":"middle"}'),
  'all keys together are accepted (under the 500 byte limit)');
select pg_temp.ok(public.workspace_style_valid('{}'), 'an empty style is valid');

-- a style with the new keys is stored through the operation
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.ok((pg_temp.one(1, 10, 'set_styles', jsonb_build_object('sheet_id', pg_temp.sh(1), 'styles',
  jsonb_build_array(jsonb_build_object('style_id', 1, 'style', jsonb_build_object('italic', true, 'font', 'cousine', 'wrap', true))))) ->> 'status') = 'applied', 'set_styles stores a style with the new keys');
select pg_temp.ok((pg_temp.one(1, 11, 'set_styles', jsonb_build_object('sheet_id', pg_temp.sh(1), 'styles',
  jsonb_build_array(jsonb_build_object('style_id', 2, 'style', jsonb_build_object('font', 'arial'))))) ->> 'status') = 'rejected', 'and refuses a font outside the library');

-- ═════ 2. frozen panes ═════
select pg_temp.ok((pg_temp.one(1, 20, 'set_freeze', jsonb_build_object('sheet_id', pg_temp.sh(1), 'frozen_rows', 2, 'frozen_cols', 1)) ->> 'status') = 'applied', 'a sheet can freeze rows and columns');
select pg_temp.ok((select frozen_rows = 2 and frozen_cols = 1 from public.workspace_sheets where id = pg_temp.sh(1)), 'and the sheet remembers them');
select pg_temp.ok((pg_temp.one(1, 21, 'set_freeze', jsonb_build_object('sheet_id', pg_temp.sh(1), 'frozen_rows', 0, 'frozen_cols', 0)) ->> 'status') = 'applied', 'zero unfreezes: accepted');
select pg_temp.ok((select frozen_rows = 0 and frozen_cols = 0 from public.workspace_sheets where id = pg_temp.sh(1)), 'and the sheet shows no frozen rows or columns');
select pg_temp.ok((pg_temp.one(1, 22, 'set_freeze', jsonb_build_object('sheet_id', pg_temp.sh(1), 'frozen_rows', 20, 'frozen_cols', 10)) ->> 'status') = 'applied', 'the largest allowed freeze is 20 rows and 10 columns');
select pg_temp.ok((pg_temp.one(1, 23, 'set_freeze', jsonb_build_object('sheet_id', pg_temp.sh(1), 'frozen_rows', 21, 'frozen_cols', 0)) ->> 'status') = 'rejected'
  and (pg_temp.one(1, 24, 'set_freeze', jsonb_build_object('sheet_id', pg_temp.sh(1), 'frozen_rows', 0, 'frozen_cols', 11)) ->> 'status') = 'rejected'
  and (pg_temp.one(1, 25, 'set_freeze', jsonb_build_object('sheet_id', pg_temp.sh(1), 'frozen_rows', -1, 'frozen_cols', 0)) ->> 'status') = 'rejected', 'more than that, or a negative number, is refused');
select pg_temp.ok((pg_temp.one(1, 26, 'set_freeze', jsonb_build_object('sheet_id', pg_temp.sh(1), 'frozen_rows', 1.5, 'frozen_cols', 0)) ->> 'status') = 'rejected'
  and (pg_temp.one(1, 27, 'set_freeze', jsonb_build_object('sheet_id', pg_temp.sh(1), 'frozen_rows', '2', 'frozen_cols', 0)) ->> 'status') = 'rejected'
  and (pg_temp.one(1, 28, 'set_freeze', jsonb_build_object('sheet_id', pg_temp.sh(1), 'frozen_cols', 0)) ->> 'status') = 'rejected', 'a fraction, text, or a missing number is refused');
select pg_temp.ok((pg_temp.one(1, 29, 'set_freeze', jsonb_build_object('sheet_id', pg_temp.sh(2), 'frozen_rows', 1, 'frozen_cols', 0)) ->> 'status') = 'rejected', 'a sheet that does not exist is refused');
-- at least one row and one column stay unfrozen: shrink a sheet to 3 rows, then try to freeze all of them
select pg_temp.one(1, 30, 'delete_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'ids', (select jsonb_agg(g) from generate_series(4, 100) g)));
select pg_temp.ok((pg_temp.one(1, 31, 'set_freeze', jsonb_build_object('sheet_id', pg_temp.sh(1), 'frozen_rows', 3, 'frozen_cols', 0)) ->> 'status') = 'rejected'
  and (pg_temp.one(1, 32, 'set_freeze', jsonb_build_object('sheet_id', pg_temp.sh(1), 'frozen_rows', 2, 'frozen_cols', 0)) ->> 'status') = 'applied', 'freezing every row is refused, all but one is allowed');
-- an editor may freeze; a viewer may not
select pg_temp.as_user(pg_temp.u(2));
select pg_temp.ok((pg_temp.one(1, 33, 'set_freeze', jsonb_build_object('sheet_id', pg_temp.sh(1), 'frozen_rows', 1, 'frozen_cols', 1)) ->> 'status') = 'applied', 'an editor can freeze');
select pg_temp.as_user(pg_temp.u(3));
select pg_temp.fails($$select public.workspace_apply_ops(pg_temp.d(1), jsonb_build_array(pg_temp.opn(34, 'set_freeze', jsonb_build_object('sheet_id', pg_temp.sh(1), 'frozen_rows', 1, 'frozen_cols', 0))))$$, 'a viewer cannot freeze', 'not allowed');
select pg_temp.as_user(pg_temp.u(1));
-- sending it again is the same answer and changes nothing
select pg_temp.ok((pg_temp.one(1, 33, 'set_freeze', jsonb_build_object('sheet_id', pg_temp.sh(1), 'frozen_rows', 5, 'frozen_cols', 5)) ->> 'status') = 'duplicate'
  and (select frozen_rows = 1 and frozen_cols = 1 from public.workspace_sheets where id = pg_temp.sh(1)), 'the same operation id again returns the first answer and changes nothing');
-- the freeze shows when the sheet is loaded
select pg_temp.ok((select (s ->> 'frozen_rows')::int = 1 and (s ->> 'frozen_cols')::int = 1 from jsonb_array_elements(public.workspace_workbook_open(pg_temp.d(1)) -> 'sheets') s limit 1), 'the freeze is part of what a browser loads');

-- ═════ 3. what did not change ═════
select pg_temp.ok((pg_temp.one(1, 40, 'move_rows', jsonb_build_object('sheet_id', pg_temp.sh(1))) ->> 'status') = 'rejected', 'operations that are still not built are still answered "not available yet"');
select pg_temp.ok((select op_type from public.workspace_operations where document_id = pg_temp.d(1) and op_id = pg_temp.k(20)) = 'set_freeze', 'the freeze is in the log under its own type');
-- the structure guard of 1112 is still there
select pg_temp.ok(pg_temp.sseq(1) >= 0 and (pg_temp.one(1, 41, 'insert_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'after', 1, 'base_seq', 0, 'ids', jsonb_build_array(1500))) ->> 'status') = 'conflict',
  'the structure guard of 1112 still refuses an insert worked out from an older copy');
reset role;
select pg_temp.ok(not has_function_privilege('anon', 'public.workspace_apply_one(uuid,bigint,uuid,uuid,text,jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.workspace_apply_one(uuid,bigint,uuid,uuid,text,jsonb)', 'execute'), 'workspace_apply_one is still not executable by anon or signed-in people');
select pg_temp.ok(not has_function_privilege('anon', 'public.workspace_apply_ops(uuid,jsonb,uuid)', 'execute') and has_function_privilege('authenticated', 'public.workspace_apply_ops(uuid,jsonb,uuid)', 'execute'),
  'workspace_apply_ops keeps its privileges');
select pg_temp.ok((select bool_and(coalesce(array_to_string(proconfig, ',') like '%search_path%', false)) from pg_proc where proname in ('workspace_apply_one', 'workspace_apply_ops', 'workspace_style_valid') and pronamespace = 'public'::regnamespace),
  'all three replaced functions have a pinned search_path');
rollback;
