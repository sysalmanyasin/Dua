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

-- Tests for 1114_workspace_undo_structure. All people, sheets and numbers here are invented.
create function pg_temp.sseq(shn int) returns bigint language sql security definer as $$ select structure_seq from public.workspace_sheets where id = pg_temp.sh(shn) $$;
-- status of one answer (what pg_temp.one / setc return), or of the i-th answer of a whole batch (what workspace_apply_ops returns)
create function pg_temp.status_of(res jsonb, i int default null) returns text language sql as $$
  select case when i is null then res ->> 'status' else res -> 'results' -> i ->> 'status' end $$;
create function pg_temp.kinds(docn int) returns text language sql security definer as $$
  select coalesce(string_agg(kind, ',' order by created_at, id), '') from public.workspace_conflicts where document_id = pg_temp.d(docn) $$;

-- Tests for 1114_workspace_undo_structure. All people, sheets and numbers here are invented.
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


create function pg_temp.dl(shn int, which text) returns int[] language sql security definer as $$
  select case when which = 'rows' then deleted_rows else deleted_cols end from public.workspace_sheets where id = pg_temp.sh(shn) $$;
create function pg_temp.reason(res jsonb) returns text language sql as $$ select res ->> 'reason' $$;
create function pg_temp.live_names(docn int) returns text language sql security definer as $$
  select coalesce(string_agg(name, ',' order by position, name), '') from public.workspace_sheets where document_id = pg_temp.d(docn) and deleted_at is null $$;

-- ═════ 1. delete remembers the ids; restore_rows puts them back where they were ═════
select pg_temp.setc(1, 100, 1, pg_temp.head(1), '[{"r":2,"c":1,"value":"two"},{"r":3,"c":1,"value":"three"},{"r":5,"c":2,"formula":"=A2+A3"}]');
select pg_temp.ok(pg_temp.dl(1, 'rows') = '{}', 'nothing is remembered as deleted yet');
select pg_temp.ok(pg_temp.status_of(pg_temp.one(1, 101, 'delete_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.head(1), 'ids', '[2,3]'::jsonb))) = 'applied', 'rows 2 and 3 are deleted');
select pg_temp.ok(pg_temp.dl(1, 'rows') = '{2,3}', 'the two ids are remembered');
select pg_temp.ok((pg_temp.order_of(1, 'rows'))[1:3] = '{1,4,5}', 'and the order closed up');
select pg_temp.ok(pg_temp.cell(1, 1, 2, 1) ->> 'value' is null, 'the typing in them was blanked (the marker row stays)');
-- the undo: restore both ids, 2 after 1 and 3 after 2, with the structure base of the delete
select pg_temp.ok(pg_temp.status_of(pg_temp.one(1, 102, 'restore_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1),
  'items', '[{"id":2,"after":1},{"id":3,"after":2}]'::jsonb))) = 'applied', 'both rows are restored');
select pg_temp.ok((pg_temp.order_of(1, 'rows'))[1:5] = '{1,2,3,4,5}', 'in their old places');
select pg_temp.ok(pg_temp.dl(1, 'rows') = '{}', 'and are no longer remembered as deleted');
select pg_temp.ok(pg_temp.status_of(pg_temp.setc(1, 103, 1, pg_temp.head(1), '[{"r":2,"c":1,"value":"two"},{"r":3,"c":1,"value":"three"}]')) = 'applied', 'their cells can be written again');
-- a non-contiguous delete comes back in the right places
select pg_temp.one(1, 104, 'delete_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'ids', '[2,4]'::jsonb));
select pg_temp.ok((pg_temp.order_of(1, 'rows'))[1:4] = '{1,3,5,6}', 'rows 2 and 4 are gone');
select pg_temp.ok(pg_temp.status_of(pg_temp.one(1, 105, 'restore_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1),
  'items', '[{"id":2,"after":1},{"id":4,"after":3}]'::jsonb))) = 'applied', 'restored in order');
select pg_temp.ok((pg_temp.order_of(1, 'rows'))[1:6] = '{1,2,3,4,5,6}', 'each one back after the id it followed');
-- the top of the sheet
select pg_temp.one(1, 106, 'delete_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'ids', '[1]'::jsonb));
select pg_temp.ok(pg_temp.status_of(pg_temp.one(1, 107, 'restore_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1),
  'items', '[{"id":1,"after":null}]'::jsonb))) = 'applied' and (pg_temp.order_of(1, 'rows'))[1] = 1, 'the first row comes back at the top (after: null)');

-- ═════ 2. what restore refuses ═════
select pg_temp.ok(pg_temp.reason(pg_temp.one(1, 110, 'restore_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'items', '[{"id":2,"after":1}]'::jsonb)))
  like '%not deleted from this sheet%', 'a row that is in the sheet cannot be restored');
select pg_temp.ok(pg_temp.reason(pg_temp.one(1, 111, 'restore_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'items', '[{"id":500,"after":1}]'::jsonb)))
  like '%not deleted from this sheet%', 'an id that never existed cannot be conjured up');
select pg_temp.ok(pg_temp.reason(pg_temp.one(1, 112, 'restore_cols', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'items', '[{"id":2,"after":1}]'::jsonb)))
  like '%not deleted from this sheet%', 'a column id is checked against the columns, not the rows');
select pg_temp.ok(pg_temp.reason(pg_temp.one(1, 113, 'restore_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'items', '[]'::jsonb)))
  like '%items must be a list of 1 to 1000%', 'an empty list is refused');
select pg_temp.ok(pg_temp.reason(pg_temp.one(1, 114, 'restore_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'items', '[{"id":"x"}]'::jsonb)))
  like '%not deleted from this sheet%', 'an id that is not a number is refused');
select pg_temp.ok(pg_temp.reason(pg_temp.one(1, 115, 'restore_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'items', '"nope"'::jsonb)))
  like '%items must be a list%', 'items that are not a list are refused');
select pg_temp.ok(pg_temp.reason(pg_temp.one(1, 116, 'restore_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'items', '[7]'::jsonb)))
  like '%every item needs%', 'an item that is not an object is refused');
-- stale structure: delete row 6, somebody then inserts a row, a restore based on the delete is a conflict and changes nothing
select pg_temp.one(1, 117, 'delete_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'ids', '[6]'::jsonb));
select pg_temp.one(1, 118, 'insert_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'after', 5, 'ids', '[1001]'::jsonb));
select pg_temp.ok(pg_temp.status_of(pg_temp.one(1, 119, 'restore_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1) - 1, 'items', '[{"id":6,"after":5}]'::jsonb))) = 'conflict',
  'a restore based on an older row layout is a structure conflict');
select pg_temp.ok(pg_temp.dl(1, 'rows') = '{6}' and not (6 = any (pg_temp.order_of(1, 'rows'))), 'and changed nothing');
select pg_temp.ok(pg_temp.kinds(1) like '%structure%', 'and was recorded');
-- an anchor that is not in the sheet any more
select pg_temp.ok(pg_temp.status_of(pg_temp.one(1, 120, 'restore_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'items', '[{"id":6,"after":4242}]'::jsonb))) = 'conflict',
  'a missing anchor is a structure conflict, nothing changes');
select pg_temp.ok(pg_temp.status_of(pg_temp.one(1, 121, 'restore_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'items', '[{"id":6,"after":1001}]'::jsonb))) = 'applied',
  'the same restore after an anchor that exists works');
-- a deleted id cannot be handed out again by insert, even if it never held a cell
select pg_temp.one(1, 122, 'delete_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'ids', '[1001]'::jsonb));
select pg_temp.ok(pg_temp.reason(pg_temp.one(1, 123, 'insert_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'after', 5, 'ids', '[1001]'::jsonb)))
  like '%used before%', 'insert refuses an id that was deleted (it can only be restored)');
-- deleting an id that is not in the sheet does not remember it
select pg_temp.one(1, 124, 'delete_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'ids', '[1001, 999]'::jsonb));
select pg_temp.ok(pg_temp.dl(1, 'rows') = '{1001}', 'only ids that really left the sheet are remembered, each once');

-- ═════ 3. columns ═════
select pg_temp.one(1, 130, 'delete_cols', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'ids', '[3]'::jsonb));
select pg_temp.ok(pg_temp.dl(1, 'cols') = '{3}' and (pg_temp.order_of(1, 'cols'))[1:4] = '{1,2,4,5}', 'a deleted column is remembered');
select pg_temp.ok(pg_temp.status_of(pg_temp.one(1, 131, 'restore_cols', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'items', '[{"id":3,"after":2}]'::jsonb))) = 'applied'
  and (pg_temp.order_of(1, 'cols'))[1:5] = '{1,2,3,4,5}' and pg_temp.dl(1, 'cols') = '{}', 'and comes back after column 2');

-- ═════ 4. only_if_blank: undoing an insert never removes somebody's typing ═════
select pg_temp.one(1, 140, 'insert_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'after', 2, 'ids', '[1010, 1011]'::jsonb));
select pg_temp.setc(1, 141, 1, pg_temp.head(1), '[{"r":1010,"c":1,"value":"typed by someone"}]');
select pg_temp.ok(pg_temp.status_of(pg_temp.one(1, 142, 'delete_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'ids', '[1010, 1011]'::jsonb, 'only_if_blank', true))) = 'conflict',
  'a delete that must only remove blank rows is refused when one has typing');
select pg_temp.ok(1010 = any (pg_temp.order_of(1, 'rows')) and 1011 = any (pg_temp.order_of(1, 'rows')) and pg_temp.cell(1, 1, 1010, 1) ->> 'value' = 'typed by someone',
  'and nothing was removed or blanked');
select pg_temp.ok(pg_temp.dl(1, 'rows') = '{1001}', 'and nothing was remembered');
select pg_temp.setc(1, 143, 1, pg_temp.head(1), '[{"r":1010,"c":1,"value":null}]');
select pg_temp.ok(pg_temp.status_of(pg_temp.one(1, 144, 'delete_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'ids', '[1010, 1011]'::jsonb, 'only_if_blank', true))) = 'applied',
  'once they are blank it works');
select pg_temp.setc(1, 145, 1, pg_temp.head(1), '[{"r":2,"c":1,"style_id":null}]');
select pg_temp.one(1, 146, 'insert_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'after', 2, 'ids', '[1020]'::jsonb));
select pg_temp.one(1, 147, 'set_styles', jsonb_build_object('sheet_id', pg_temp.sh(1), 'styles', '[{"style_id":1,"style":{"weight":"bold"}}]'::jsonb));
select pg_temp.setc(1, 148, 1, pg_temp.head(1), '[{"r":1020,"c":1,"style_id":1}]');
select pg_temp.ok(pg_temp.status_of(pg_temp.one(1, 149, 'delete_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'ids', '[1020]'::jsonb, 'only_if_blank', true))) = 'conflict',
  'a format counts as something put in the row');
select pg_temp.ok(pg_temp.status_of(pg_temp.one(1, 150, 'delete_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'ids', '[1020]'::jsonb))) = 'applied',
  'without only_if_blank an ordinary delete is unchanged');

-- ═════ 5. restore_sheet ═════
select pg_temp.one(1, 160, 'add_sheet', jsonb_build_object('sheet_id', pg_temp.sh(2), 'name', 'Archive'));
select pg_temp.setc(1, 161, 2, pg_temp.head(1), '[{"r":1,"c":1,"value":"kept"}]');
select pg_temp.ok(pg_temp.live_names(1) = 'Stock,Archive', 'two sheets');
select pg_temp.one(1, 162, 'delete_sheet', jsonb_build_object('sheet_id', pg_temp.sh(2)));
select pg_temp.ok(pg_temp.live_names(1) = 'Stock', 'the second sheet is deleted');
select pg_temp.one(1, 1630, 'add_sheet', jsonb_build_object('sheet_id', pg_temp.sh(4), 'name', 'Spare'));
select pg_temp.one(1, 1631, 'delete_sheet', jsonb_build_object('sheet_id', pg_temp.sh(4)));
select pg_temp.ok(pg_temp.status_of(pg_temp.one(1, 163, 'restore_sheet', jsonb_build_object('sheet_id', pg_temp.sh(2)))) = 'applied', 'it is restored');
select pg_temp.ok(pg_temp.live_names(1) = 'Stock,Archive' and pg_temp.cell(1, 2, 1, 1) ->> 'value' = 'kept', 'with its name, its place and its cells, and no other deleted sheet came back with it');
select pg_temp.ok(pg_temp.reason(pg_temp.one(1, 164, 'restore_sheet', jsonb_build_object('sheet_id', pg_temp.sh(2)))) like '%not deleted%', 'a sheet that is not deleted cannot be restored');
select pg_temp.ok(pg_temp.reason(pg_temp.one(1, 165, 'restore_sheet', jsonb_build_object('sheet_id', pg_temp.sh(99)))) like '%not deleted%', 'an unknown sheet cannot be restored');
select pg_temp.ok(pg_temp.reason(pg_temp.one(1, 166, 'restore_sheet', jsonb_build_object('sheet_id', 'nope'))) like '%sheet_id must be a uuid%', 'a sheet id that is not an id is refused');
-- the name was taken meanwhile
select pg_temp.one(1, 167, 'delete_sheet', jsonb_build_object('sheet_id', pg_temp.sh(2)));
select pg_temp.one(1, 168, 'add_sheet', jsonb_build_object('sheet_id', pg_temp.sh(3), 'name', 'ARCHIVE'));
select pg_temp.ok(pg_temp.reason(pg_temp.one(1, 169, 'restore_sheet', jsonb_build_object('sheet_id', pg_temp.sh(2)))) like '%already exists%', 'a name used meanwhile (ignoring capitals) blocks the restore, which changes nothing');
select pg_temp.ok(pg_temp.live_names(1) = 'Stock,ARCHIVE', 'the live sheets are as they were');
-- the limit of 20 sheets
select pg_temp.one(1, 170, 'delete_sheet', jsonb_build_object('sheet_id', pg_temp.sh(3)));
select pg_temp.one(1, 171 + g, 'add_sheet', jsonb_build_object('sheet_id', pg_temp.sh(10 + g), 'name', 'Filler ' || g)) from generate_series(1, 19) g;
select pg_temp.ok(pg_temp.reason(pg_temp.one(1, 200, 'restore_sheet', jsonb_build_object('sheet_id', pg_temp.sh(2)))) like '%at most 20 sheets%', 'a workbook already at 20 sheets cannot take one more back');

-- ═════ 6. who may do it ═════
select pg_temp.as_user(pg_temp.u(3));
select pg_temp.fails($q$select pg_temp.one(1, 210, 'restore_sheet', jsonb_build_object('sheet_id', pg_temp.sh(2)))$q$, 'a viewer cannot restore a sheet', 'not allowed');
select pg_temp.fails($q$select pg_temp.one(1, 211, 'restore_rows', jsonb_build_object('sheet_id', pg_temp.sh(1), 'base_seq', pg_temp.sseq(1), 'items', '[{"id":6,"after":1}]'::jsonb))$q$, 'a viewer cannot restore rows', 'not allowed');
reset role;
select pg_temp.ok(not has_function_privilege('anon', 'public.workspace_apply_ops(uuid, jsonb, uuid)', 'execute'), 'anon cannot run the apply function');
select pg_temp.ok(not has_function_privilege('anon', 'public.workspace_apply_one(uuid, bigint, uuid, uuid, text, jsonb)', 'execute'), 'anon cannot run the inner function either');
select pg_temp.ok(not has_function_privilege('authenticated', 'public.workspace_apply_one(uuid, bigint, uuid, uuid, text, jsonb)', 'execute'), 'and neither can a signed-in browser');
select pg_temp.ok((select bool_and(array_to_string(proconfig, ',') like '%search_path=public, pg_temp%') from pg_proc where proname in ('workspace_apply_ops', 'workspace_apply_one')), 'both functions keep search_path = public, pg_temp');
select pg_temp.ok((select pg_get_constraintdef(oid) like '%restore_rows%' and pg_get_constraintdef(oid) like '%restore_cols%' and pg_get_constraintdef(oid) like '%restore_sheet%' from pg_constraint where conname = 'workspace_operations_op_type_check'), 'the operation-type list names the three new operations');
rollback;
