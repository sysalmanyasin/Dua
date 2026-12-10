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

-- Tests for 1115_workspace_sort_hide_duplicate. All people, sheets and numbers here are invented.
create function pg_temp.sseq(shn int) returns bigint language sql security definer as $$ select structure_seq from public.workspace_sheets where id = pg_temp.sh(shn) $$;
-- status of one answer (what pg_temp.one / setc return), or of the i-th answer of a whole batch (what workspace_apply_ops returns)
create function pg_temp.status_of(res jsonb, i int default null) returns text language sql as $$
  select case when i is null then res ->> 'status' else res -> 'results' -> i ->> 'status' end $$;
create function pg_temp.kinds(docn int) returns text language sql security definer as $$
  select coalesce(string_agg(kind, ',' order by created_at, id), '') from public.workspace_conflicts where document_id = pg_temp.d(docn) $$;

-- Tests for 1115_workspace_sort_hide_duplicate. All people, sheets and numbers here are invented.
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


create function pg_temp.live_names(docn int) returns text language sql security definer as $$
  select coalesce(string_agg(name, ',' order by position, name), '') from public.workspace_sheets where document_id = pg_temp.d(docn) and deleted_at is null $$;


create function pg_temp.nconf(docn int) returns int language sql security definer as $$ select count(*)::int from public.workspace_conflicts where document_id = pg_temp.d(docn) $$;
create function pg_temp.sizes(shn int, which text) returns jsonb language sql security definer as $$
  select case when which = 'rows' then row_sizes else col_sizes end from public.workspace_sheets where id = pg_temp.sh(shn) $$;
create function pg_temp.ncells(shn int) returns int language sql security definer as $$
  select count(*)::int from public.workspace_cells where sheet_id = pg_temp.sh(shn) and (value is not null or formula is not null or style_id is not null) $$;
create function pg_temp.nstyles(shn int) returns int language sql security definer as $$ select count(*)::int from public.workspace_sheet_styles where sheet_id = pg_temp.sh(shn) $$;
create function pg_temp.reason(res jsonb) returns text language sql as $$ select res ->> 'reason' $$;

-- ═════ 1. sort_range is all or nothing ═════
select pg_temp.one(1, 100, 'set_styles', jsonb_build_object('sheet_id', pg_temp.sh(1), 'styles', '[{"style_id":1,"style":{"weight":"bold"}}]'::jsonb));
select pg_temp.setc(1, 101, 1, pg_temp.head(1), '[{"r":1,"c":1,"value":"b"},{"r":2,"c":1,"value":"c"},{"r":3,"c":1,"value":"a","style_id":1}]');
select pg_temp.ok(pg_temp.status_of(pg_temp.one(1, 102, 'sort_range', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.head(1), 'rows', '[1,2,3]'::jsonb, 'cols', '[1]'::jsonb,
  'cells', '[{"r":1,"c":1,"value":"a","style_id":1},{"r":2,"c":1,"value":"b"},{"r":3,"c":1,"value":"c"}]'::jsonb))) = 'applied', 'a sort writes the new order');
select pg_temp.ok(pg_temp.cell(1, 1, 1, 1) ->> 'value' = 'a' and pg_temp.cell(1, 1, 3, 1) ->> 'value' = 'c', 'the cells are in the new order');
select pg_temp.ok((pg_temp.cell(1, 1, 1, 1) ->> 'last_seq')::bigint = pg_temp.head(1), 'written at the seq of the sort');
-- somebody changes A2 after the view the sort was based on
select pg_temp.setc(1, 103, 1, pg_temp.head(1), '[{"r":2,"c":1,"value":"theirs"}]');
select pg_temp.ok(pg_temp.nconf(1) = 0, 'no conflict recorded so far');
select pg_temp.ok(pg_temp.status_of(pg_temp.one(1, 104, 'sort_range', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.head(1) - 1, 'rows', '[1,2,3]'::jsonb, 'cols', '[1]'::jsonb,
  'cells', '[{"r":1,"c":1,"value":"x"},{"r":2,"c":1,"value":"y"},{"r":3,"c":1,"value":"z"}]'::jsonb))) = 'conflict', 'a cell in the way refuses the whole sort');
select pg_temp.ok(pg_temp.cell(1, 1, 1, 1) ->> 'value' = 'a' and pg_temp.cell(1, 1, 2, 1) ->> 'value' = 'theirs' and pg_temp.cell(1, 1, 3, 1) ->> 'value' = 'c', 'and not one cell was written, not even the ones that were free');
select pg_temp.ok(pg_temp.nconf(1) = 0, 'and nothing is left in the conflict list (the refusal is the answer)');
select pg_temp.ok(jsonb_array_length(pg_temp.one(1, 105, 'sort_range', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.head(1) - 2, 'rows', '[1,2,3]'::jsonb, 'cols', '[1]'::jsonb,
  'cells', '[{"r":2,"c":1,"value":"y"}]'::jsonb)) -> 'conflicts') = 1, 'the answer names the cell in the way');
-- the same writes as an ordinary set_cells: the free cells are written and the one in the way is recorded
select pg_temp.ok(pg_temp.status_of(pg_temp.setc(1, 106, 1, pg_temp.head(1) - 3, '[{"r":1,"c":1,"value":"x"},{"r":2,"c":1,"value":"y"},{"r":3,"c":1,"value":"z"}]')) = 'conflict'
  and pg_temp.cell(1, 1, 3, 1) ->> 'value' = 'z' and pg_temp.nconf(1) >= 1, 'for contrast, an ordinary write applies the free cells and records the one in the way');
-- "atomic" on a plain set_cells is the same promise
select pg_temp.ok(pg_temp.status_of(pg_temp.one(1, 107, 'set_cells', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', 0, 'atomic', true, 'cells', '[{"r":1,"c":1,"value":"p"}]'::jsonb))) = 'conflict', 'set_cells with atomic: true is refused whole when a cell is in the way');

-- ═════ 2. what sort_range refuses ═════
select pg_temp.ok(pg_temp.reason(pg_temp.one(1, 110, 'sort_range', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', 0, 'rows', '[1]'::jsonb, 'cols', '[1]'::jsonb, 'cells', '[{"r":2,"c":1,"value":"outside"}]'::jsonb)))
  like '%inside the block%', 'a cell outside the block is refused');
select pg_temp.ok(pg_temp.reason(pg_temp.one(1, 111, 'sort_range', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', 0, 'rows', '"x"'::jsonb, 'cols', '[1]'::jsonb, 'cells', '[]'::jsonb)))
  like '%list the ids of the block%', 'rows must be a list');
select pg_temp.ok(pg_temp.reason(pg_temp.one(1, 112, 'sort_range', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', 0, 'rows', '[1]'::jsonb, 'cols', '[1]'::jsonb, 'cells', '[]'::jsonb)))
  like '%1 to 5000 cells%', 'an empty list of cells is refused');
select pg_temp.ok(pg_temp.status_of(pg_temp.one(1, 113, 'sort_range', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.head(1), 'rows', '[777]'::jsonb, 'cols', '[1]'::jsonb, 'cells', '[{"r":777,"c":1,"value":"x"}]'::jsonb))) = 'conflict',
  'a row that is not in the sheet is refused as a conflict');

-- ═════ 3. hidden rows and columns are a size of 0 ═════
select pg_temp.ok(pg_temp.status_of(pg_temp.one(1, 120, 'resize', jsonb_build_object('sheet_id', pg_temp.sh(1), 'rows', '{"2":0,"3":40}'::jsonb, 'cols', '{"1":0}'::jsonb))) = 'applied', 'a size of 0 is accepted');
select pg_temp.ok((pg_temp.sizes(1, 'rows') ->> '2') = '0' and (pg_temp.sizes(1, 'cols') ->> '1') = '0', 'and stored: those are hidden');
select pg_temp.ok(pg_temp.reason(pg_temp.one(1, 121, 'resize', jsonb_build_object('sheet_id', pg_temp.sh(1), 'rows', '{"2":5}'::jsonb))) like '%0 (hidden)%', '5 is still not a size');
select pg_temp.one(1, 122, 'resize', jsonb_build_object('sheet_id', pg_temp.sh(1), 'rows', '{"2":null}'::jsonb));
select pg_temp.ok(not (pg_temp.sizes(1, 'rows') ? '2'), 'null shows the row again at the standard size');

-- ═════ 4. duplicate_sheet ═════
select pg_temp.one(1, 130, 'set_freeze', jsonb_build_object('sheet_id', pg_temp.sh(1), 'frozen_rows', 2, 'frozen_cols', 1));
select pg_temp.one(1, 131, 'delete_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'ids', '[9]'::jsonb));
select pg_temp.ok(pg_temp.status_of(pg_temp.one(1, 132, 'duplicate_sheet', jsonb_build_object('sheet_id', pg_temp.sh(1), 'new_id', pg_temp.sh(2), 'name', 'Stock copy'))) = 'applied', 'a sheet is duplicated');
select pg_temp.ok(pg_temp.ncells(2) = pg_temp.ncells(1) and pg_temp.ncells(2) >= 3, 'with every filled cell');
select pg_temp.ok(pg_temp.nstyles(2) = pg_temp.nstyles(1) and pg_temp.nstyles(2) >= 1, 'and its formats');
select pg_temp.ok(pg_temp.sizes(2, 'rows') = pg_temp.sizes(1, 'rows') and pg_temp.sizes(2, 'cols') = pg_temp.sizes(1, 'cols'), 'and its sizes (hidden rows stay hidden)');
select pg_temp.ok((select frozen_rows = 2 and frozen_cols = 1 and row_order = (select row_order from public.workspace_sheets where id = pg_temp.sh(1)) and col_order = (select col_order from public.workspace_sheets where id = pg_temp.sh(1))
  from public.workspace_sheets where id = pg_temp.sh(2)), 'its frozen panes and its rows and columns');
select pg_temp.ok((pg_temp.cell(1, 2, 3, 1) ->> 'last_seq')::bigint = pg_temp.head(1), 'the copy''s cells carry the seq of the duplicate');
select pg_temp.ok(pg_temp.live_names(1) = 'Stock,Stock copy', 'the copy is the last tab');
select pg_temp.setc(1, 133, 2, pg_temp.head(1), '[{"r":1,"c":1,"value":"changed in the copy"}]');
select pg_temp.ok(pg_temp.cell(1, 1, 1, 1) ->> 'value' = 'x' and pg_temp.cell(1, 2, 1, 1) ->> 'value' = 'changed in the copy', 'the copy is independent of the original');
select pg_temp.ok(pg_temp.reason(pg_temp.one(1, 134, 'duplicate_sheet', jsonb_build_object('sheet_id', pg_temp.sh(1), 'new_id', pg_temp.sh(2), 'name', 'Again'))) like '%already used%', 'an id that is used is refused');
select pg_temp.ok(pg_temp.reason(pg_temp.one(1, 135, 'duplicate_sheet', jsonb_build_object('sheet_id', pg_temp.sh(1), 'new_id', pg_temp.sh(3), 'name', 'stock COPY'))) like '%already exists%', 'a name that is taken (ignoring capitals) is refused');
select pg_temp.ok(pg_temp.live_names(1) = 'Stock,Stock copy', 'and nothing was added');

-- ═════ 5. who may do it, and the hygiene ═════
select pg_temp.as_user(pg_temp.u(3));
select pg_temp.fails($q$select pg_temp.one(1, 140, 'sort_range', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', 0, 'rows', '[1]'::jsonb, 'cols', '[1]'::jsonb, 'cells', '[{"r":1,"c":1,"value":"x"}]'::jsonb))$q$, 'a viewer cannot sort', 'not allowed');
select pg_temp.fails($q$select pg_temp.one(1, 141, 'duplicate_sheet', jsonb_build_object('sheet_id', pg_temp.sh(1), 'new_id', pg_temp.sh(4), 'name', 'Mine'))$q$, 'a viewer cannot duplicate a sheet', 'not allowed');
reset role;
select pg_temp.ok(not has_function_privilege('anon', 'public.workspace_apply_ops(uuid, jsonb, uuid)', 'execute'), 'anon cannot run the apply function');
select pg_temp.ok(not has_function_privilege('authenticated', 'public.workspace_apply_one(uuid, bigint, uuid, uuid, text, jsonb)', 'execute'), 'and a browser cannot run the inner one');
select pg_temp.ok((select bool_and(array_to_string(proconfig, ',') like '%search_path=public, pg_temp%') from pg_proc where proname in ('workspace_apply_ops', 'workspace_apply_one')), 'both functions keep search_path = public, pg_temp');
rollback;
