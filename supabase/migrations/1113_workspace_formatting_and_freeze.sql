-- Workspace 1113: more formatting and frozen panes (owner request 28 Nov 2026: "a full toolbar with all options that work").
--
-- Styles gain five keys: italic, underline, strike, wrap (each true or false) and font, one of the fonts in the font library
-- (vendor/fonts): inter, carlito (Calibri-sized), caladea (Cambria-sized), cousine (Courier New-sized), plex-mono, comic-neue, naskh.
-- Existing styles stay valid (the rules only grew). A new operation, set_freeze, sets how many rows and columns stay in view while
-- the rest scrolls (0 to 20 rows, 0 to 10 columns; at least one row and one column stay unfrozen). Last writer wins, as for resize.
-- Fix-forward: 1102, 1111 and 1112 are not edited. Three functions are replaced with their earlier text plus the change
-- (create or replace keeps their privileges), and the operation-type check of workspace_operations is widened. The two SECURITY DEFINER
-- functions are written with search_path = public, pg_temp, as migration 1410 set them (a replace must not undo that); the style
-- validator is not a definer and keeps search_path = public.
alter table public.workspace_operations drop constraint workspace_operations_op_type_check;
alter table public.workspace_operations add constraint workspace_operations_op_type_check check (op_type in ('set_cells', 'set_styles',
  'insert_rows', 'delete_rows', 'move_rows', 'insert_cols', 'delete_cols', 'move_cols', 'resize', 'add_sheet', 'rename_sheet', 'delete_sheet',
  'reorder_sheets', 'duplicate_sheet', 'sort_range', 'restore_snapshot', 'set_freeze'));

create or replace function public.workspace_style_valid(p jsonb) returns boolean
language plpgsql immutable set search_path = public as $$
declare k text; b jsonb; side text; nf jsonb;
begin
  if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text) > 500 then return false; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('weight', 'size', 'color', 'bg', 'borders', 'halign', 'valign', 'numfmt', 'italic', 'underline', 'strike', 'wrap', 'font') then return false; end if;
  end loop;
  if p ? 'weight' and (jsonb_typeof(p -> 'weight') is distinct from 'string' or (p ->> 'weight') not in ('normal', 'bold')) then return false; end if;
  if p ? 'size' and not coalesce(public.workspace_json_int(p -> 'size') between 8 and 72, false) then return false; end if;
  if p ? 'color' and (jsonb_typeof(p -> 'color') is distinct from 'string' or (p ->> 'color') !~ '^#[0-9a-fA-F]{6}$') then return false; end if;
  if p ? 'bg' and (jsonb_typeof(p -> 'bg') is distinct from 'string' or (p ->> 'bg') !~ '^#[0-9a-fA-F]{6}$') then return false; end if;
  if p ? 'halign' and (jsonb_typeof(p -> 'halign') is distinct from 'string' or (p ->> 'halign') not in ('left', 'center', 'right')) then return false; end if;
  if p ? 'valign' and (jsonb_typeof(p -> 'valign') is distinct from 'string' or (p ->> 'valign') not in ('top', 'middle', 'bottom')) then return false; end if;
  if p ? 'italic' and jsonb_typeof(p -> 'italic') is distinct from 'boolean' then return false; end if;
  if p ? 'underline' and jsonb_typeof(p -> 'underline') is distinct from 'boolean' then return false; end if;
  if p ? 'strike' and jsonb_typeof(p -> 'strike') is distinct from 'boolean' then return false; end if;
  if p ? 'wrap' and jsonb_typeof(p -> 'wrap') is distinct from 'boolean' then return false; end if;
  if p ? 'font' and (jsonb_typeof(p -> 'font') is distinct from 'string'
     or (p ->> 'font') not in ('inter', 'carlito', 'caladea', 'cousine', 'plex-mono', 'comic-neue', 'naskh')) then return false; end if;
  if p ? 'borders' then
    b := p -> 'borders';
    if jsonb_typeof(b) is distinct from 'object' then return false; end if;
    for side in select jsonb_object_keys(b) loop
      if side not in ('top', 'right', 'bottom', 'left') or jsonb_typeof(b -> side) is distinct from 'string'
         or (b ->> side) not in ('thin', 'medium', 'thick') then return false; end if;
    end loop;
  end if;
  if p ? 'numfmt' then
    nf := p -> 'numfmt';
    if jsonb_typeof(nf) is distinct from 'object' then return false; end if;
    for k in select jsonb_object_keys(nf) loop
      if k not in ('type', 'decimals', 'currency', 'pattern') then return false; end if;
    end loop;
    if nf ? 'type' and (jsonb_typeof(nf -> 'type') is distinct from 'string' or (nf ->> 'type') not in ('general', 'number', 'currency', 'percent', 'date')) then return false; end if;
    if nf ? 'decimals' and not coalesce(public.workspace_json_int(nf -> 'decimals') between 0 and 10, false) then return false; end if;
    if nf ? 'currency' and (jsonb_typeof(nf -> 'currency') is distinct from 'string' or (nf ->> 'currency') !~ '^[A-Z]{3}$') then return false; end if;
    if nf ? 'pattern' and (jsonb_typeof(nf -> 'pattern') is distinct from 'string' or (nf ->> 'pattern') not in ('dd/mm/yyyy', 'yyyy-mm-dd', 'dd mmm yyyy')) then return false; end if;
  end if;
  return true;
end $$;

create or replace function public.workspace_apply_ops(p_doc uuid, p_ops jsonb, p_device uuid default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r text; d public.workspace_documents; staff uuid; o jsonb; opid uuid; typ text; pl jsonb; head bigint; start_head bigint;
  ex public.workspace_operations; res jsonb; results jsonb := '[]'::jsonb; st text; eff jsonb; stored jsonb; n int;
begin
  r := public.workspace_role(p_doc);
  if r is null or r not in ('owner', 'editor') then raise exception 'not allowed' using errcode = '42501'; end if;
  if jsonb_typeof(p_ops) is distinct from 'array' or jsonb_array_length(p_ops) not between 1 and 200 then raise exception 'send 1 to 200 operations' using errcode = 'WS001'; end if;
  if octet_length(p_ops::text) > 4000000 then raise exception 'that batch is too large' using errcode = 'WS001'; end if;
  select * into d from public.workspace_documents where id = p_doc for update;
  if d.kind <> 'workbook' then raise exception 'not a workbook'; end if;
  if d.archived_at is not null then raise exception 'the document is archived'; end if;
  -- check every envelope before writing anything
  for o in select value from jsonb_array_elements(p_ops) loop
    if jsonb_typeof(o) is distinct from 'object' or public.workspace_uuid_or_null(o ->> 'operation_id') is null
       or jsonb_typeof(o -> 'operation_type') is distinct from 'string' or (o ->> 'operation_type') not in ('set_cells', 'set_styles', 'insert_rows',
         'delete_rows', 'move_rows', 'insert_cols', 'delete_cols', 'move_cols', 'resize', 'add_sheet', 'rename_sheet', 'delete_sheet',
         'reorder_sheets', 'duplicate_sheet', 'sort_range', 'set_freeze') then
      raise exception 'every operation needs an operation_id and a known operation_type' using errcode = 'WS001';
    end if;
  end loop;
  staff := public.workspace_my_staff_id();
  head := d.head_version;
  start_head := head;

  for o in select value from jsonb_array_elements(p_ops) loop
    opid := (o ->> 'operation_id')::uuid;
    typ := o ->> 'operation_type';
    pl := coalesce(o -> 'payload', 'null'::jsonb);
    select * into ex from public.workspace_operations where document_id = p_doc and op_id = opid;
    if found then
      results := results || jsonb_build_array(jsonb_build_object('operation_id', opid, 'status', 'duplicate', 'seq', ex.seq,
        'original_status', coalesce(ex.result ->> 'status', ex.status), 'result', ex.result));
      continue;
    end if;
    head := head + 1;
    if octet_length(pl::text) > 262144 then
      res := jsonb_build_object('status', 'rejected', 'reason', 'that operation is too large', 'effective', '{}'::jsonb);
    else
      begin
        res := public.workspace_apply_one(p_doc, head, auth.uid(), staff, typ, pl);
      exception when sqlstate 'WS001' then
        res := jsonb_build_object('status', 'rejected', 'reason', sqlerrm, 'effective', '{}'::jsonb);
      end;
    end if;
    st := res ->> 'status';
    eff := coalesce(res -> 'effective', '{}'::jsonb);
    stored := res - 'effective';
    insert into public.workspace_operations (document_id, seq, op_id, device_id, actor_user, op_type, base_seq, payload, status, result)
      values (p_doc, head, opid, p_device, auth.uid(), typ, coalesce(public.workspace_json_int(o -> 'base_seq'), public.workspace_json_int(pl -> 'base_seq'), 0),
              case when st = 'rejected' then (case when octet_length(pl::text) <= 262144 then coalesce(pl, '{}'::jsonb) else '{}'::jsonb end) else eff end,
              case when st = 'rejected' then 'rejected'
                   when st = 'conflict' and coalesce((res ->> 'applied_cells')::int, 0) = 0 then 'conflict'
                   else 'applied' end,
              stored);
    results := results || jsonb_build_array(jsonb_build_object('operation_id', opid, 'seq', head) || stored);
  end loop;

  if head > start_head then
    update public.workspace_documents set head_version = head, updated_at = now(), updated_by = auth.uid() where id = p_doc;
    if head / 200 > start_head / 200 then
      perform public.workspace_store_snapshot(p_doc, head, 'checkpoint', null, auth.uid());
    end if;
  end if;
  return jsonb_build_object('results', results, 'head_seq', head);
end $$;

create or replace function public.workspace_apply_one(p_doc uuid, p_seq bigint, p_user uuid, p_staff uuid, p_type text, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  sid uuid; sh public.workspace_sheets; cell jsonb; cr int; cc int; base bigint; base_default bigint; ex public.workspace_cells;
  nv jsonb; nf text; ns int; eff jsonb := '[]'::jsonb; confs jsonb := '[]'::jsonb; n_applied int := 0; cid uuid; total int;
  ids int[]; anchor int; idx int; new_order int[]; item jsonb; nm text; live int; pos int; st jsonb; k text; v jsonb; sizes jsonb;
  names uuid[]; cur uuid[]; kind_cols boolean; maxn int; unit text; dh bigint; sb bigint; fr int; fcn int;
begin
  if jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'the operation needs a payload object' using errcode = 'WS001'; end if;
  sid := public.workspace_uuid_or_null(p_payload ->> 'sheet_id');

  if p_type = 'add_sheet' then
    if sid is null then raise exception 'sheet_id must be a uuid' using errcode = 'WS001'; end if;
    nm := trim(coalesce(p_payload ->> 'name', ''));
    if jsonb_typeof(p_payload -> 'name') is distinct from 'string' or length(nm) not between 1 and 31 then raise exception 'a sheet name must be 1 to 31 characters' using errcode = 'WS001'; end if;
    if exists (select 1 from public.workspace_sheets where id = sid) then raise exception 'that sheet id is already used' using errcode = 'WS001'; end if;
    select count(*), coalesce(max(position) + 1, 0) into live, pos from public.workspace_sheets where document_id = p_doc and deleted_at is null;
    if live >= 20 then raise exception 'a workbook can have at most 20 sheets' using errcode = 'WS001'; end if;
    if exists (select 1 from public.workspace_sheets where document_id = p_doc and deleted_at is null and lower(name) = lower(nm)) then
      raise exception 'a sheet with that name already exists' using errcode = 'WS001';
    end if;
    insert into public.workspace_sheets (id, document_id, name, position, row_order, col_order, created_by)
      values (sid, p_doc, nm, pos, (select array_agg(g) from generate_series(1, 100) g), (select array_agg(g) from generate_series(1, 26) g), p_user);
    return jsonb_build_object('status', 'applied', 'effective', jsonb_build_object('sheet_id', sid, 'name', nm, 'position', pos));
  end if;

  if p_type = 'reorder_sheets' then
    if jsonb_typeof(p_payload -> 'order') is distinct from 'array' then raise exception 'order must be a list of sheet ids' using errcode = 'WS001'; end if;
    select array_agg(public.workspace_uuid_or_null(e) order by o) into names from jsonb_array_elements_text(p_payload -> 'order') with ordinality t(e, o);
    select array_agg(id order by id) into cur from public.workspace_sheets where document_id = p_doc and deleted_at is null;
    if names is null or array_position(names, null) is not null or (select array_agg(x order by x) from unnest(names) x) is distinct from cur then
      raise exception 'order must list every sheet of the workbook exactly once' using errcode = 'WS001';
    end if;
    update public.workspace_sheets s set position = t.o - 1 from unnest(names) with ordinality t(id, o) where s.id = t.id;
    return jsonb_build_object('status', 'applied', 'effective', jsonb_build_object('order', to_jsonb(names)));
  end if;

  -- everything else addresses an existing sheet of this workbook
  select * into sh from public.workspace_sheets where id = sid and document_id = p_doc and deleted_at is null;
  if not found then raise exception 'sheet not found' using errcode = 'WS001'; end if;
  -- Structure guard (1112). Formulas are stored as A1 text, so a formula written from a copy that is older than the last change
  -- of rows or columns would silently point at the wrong cells. A change from an EARLIER batch has structure_seq <= dh (the
  -- committed head of the document). A change made earlier in THIS batch has structure_seq > dh, because head_version only
  -- moves at the end of the batch: that is how the rewritten formulas that travel with an insert or delete are let through.
  select head_version into dh from public.workspace_documents where id = p_doc;

  if p_type = 'rename_sheet' then
    nm := trim(coalesce(p_payload ->> 'name', ''));
    if jsonb_typeof(p_payload -> 'name') is distinct from 'string' or length(nm) not between 1 and 31 then raise exception 'a sheet name must be 1 to 31 characters' using errcode = 'WS001'; end if;
    if exists (select 1 from public.workspace_sheets where document_id = p_doc and deleted_at is null and id <> sid and lower(name) = lower(nm)) then
      raise exception 'a sheet with that name already exists' using errcode = 'WS001';
    end if;
    update public.workspace_sheets set name = nm where id = sid;
    return jsonb_build_object('status', 'applied', 'effective', jsonb_build_object('sheet_id', sid, 'name', nm));
  end if;

  if p_type = 'delete_sheet' then
    select count(*) into live from public.workspace_sheets where document_id = p_doc and deleted_at is null;
    if live <= 1 then raise exception 'a workbook needs at least one sheet' using errcode = 'WS001'; end if;
    update public.workspace_sheets set deleted_at = now() where id = sid;
    return jsonb_build_object('status', 'applied', 'effective', jsonb_build_object('sheet_id', sid));
  end if;

  if p_type = 'set_styles' then
    if jsonb_typeof(p_payload -> 'styles') is distinct from 'array' or jsonb_array_length(p_payload -> 'styles') not between 1 and 200 then
      raise exception 'styles must be a list of 1 to 200 styles' using errcode = 'WS001';
    end if;
    for item in select value from jsonb_array_elements(p_payload -> 'styles') loop
      ns := public.workspace_json_int(item -> 'style_id');
      if ns is null or ns not between 1 and 10000 then raise exception 'a style id must be 1 to 10000' using errcode = 'WS001'; end if;
      if not public.workspace_style_valid(item -> 'style') then raise exception 'a style is not valid' using errcode = 'WS001'; end if;
      insert into public.workspace_sheet_styles (sheet_id, style_id, style) values (sid, ns, item -> 'style')
        on conflict (sheet_id, style_id) do update set style = excluded.style;
    end loop;
    if (select count(*) from public.workspace_sheet_styles where sheet_id = sid) > 500 then raise exception 'a sheet can have at most 500 styles' using errcode = 'WS001'; end if;
    return jsonb_build_object('status', 'applied', 'effective', p_payload);
  end if;

  if p_type = 'set_cells' then
    if jsonb_typeof(p_payload -> 'cells') is distinct from 'array' or jsonb_array_length(p_payload -> 'cells') not between 1 and 5000 then
      raise exception 'cells must be a list of 1 to 5000 cells' using errcode = 'WS001';
    end if;
    base_default := public.workspace_json_int(p_payload -> 'base_seq');
    for cell in select value from jsonb_array_elements(p_payload -> 'cells') loop
      cr := public.workspace_json_int(cell -> 'r');
      cc := public.workspace_json_int(cell -> 'c');
      if cr is null or cc is null or cr < 1 or cc < 1 or cr > 2147483647 or cc > 2147483647 then raise exception 'every cell needs a row id r and a column id c' using errcode = 'WS001'; end if;
      base := coalesce(public.workspace_json_int(cell -> 'base_seq'), base_default);
      if base is null or base < 0 then raise exception 'every cell needs a base_seq (the seq you last saw)' using errcode = 'WS001'; end if;
      nv := case when cell -> 'value' = 'null'::jsonb then null else cell -> 'value' end;
      if nv is not null and jsonb_typeof(nv) not in ('number', 'string', 'boolean') then raise exception 'a cell value must be a number, text or true/false' using errcode = 'WS001'; end if;
      if nv is not null and jsonb_typeof(nv) = 'string' and length(nv #>> '{}') > 32767 then raise exception 'a cell can hold at most 32,767 characters' using errcode = 'WS001'; end if;
      nf := null;
      if cell -> 'formula' is not null and cell -> 'formula' <> 'null'::jsonb then
        if jsonb_typeof(cell -> 'formula') <> 'string' then raise exception 'a formula must be text' using errcode = 'WS001'; end if;
        nf := cell ->> 'formula';
        if left(nf, 1) <> '=' or length(nf) not between 2 and 1000 then raise exception 'a formula starts with = and is at most 1,000 characters' using errcode = 'WS001'; end if;
      end if;
      if nv is not null and nf is not null then raise exception 'a cell holds a value or a formula, not both' using errcode = 'WS001'; end if;
      ns := null;
      if cell -> 'style_id' is not null and cell -> 'style_id' <> 'null'::jsonb then
        ns := public.workspace_json_int(cell -> 'style_id');
        if ns is null or not exists (select 1 from public.workspace_sheet_styles where sheet_id = sid and style_id = ns) then raise exception 'unknown style' using errcode = 'WS001'; end if;
      end if;

      if not (cr = any (sh.row_order) and cc = any (sh.col_order)) then
        insert into public.workspace_conflicts (document_id, op_id, actor_staff_id, kind, target, server_state, local_state)
          values (p_doc, gen_random_uuid(), p_staff, 'target_deleted', jsonb_build_object('sheet_id', sid, 'r', cr, 'c', cc), null,
                  jsonb_build_object('value', nv, 'formula', nf, 'style_id', ns)) returning id into cid;
        confs := confs || jsonb_build_array(jsonb_build_object('conflict_id', cid, 'r', cr, 'c', cc, 'kind', 'target_deleted'));
        continue;
      end if;
      if nf is not null and base < sh.structure_seq and sh.structure_seq <= dh then
        insert into public.workspace_conflicts (document_id, op_id, actor_staff_id, kind, target, server_state, local_state)
          values (p_doc, gen_random_uuid(), p_staff, 'structure', jsonb_build_object('sheet_id', sid, 'r', cr, 'c', cc),
                  jsonb_build_object('structure_seq', sh.structure_seq),
                  jsonb_build_object('value', nv, 'formula', nf, 'style_id', ns)) returning id into cid;
        confs := confs || jsonb_build_array(jsonb_build_object('conflict_id', cid, 'r', cr, 'c', cc, 'kind', 'structure'));
        continue;
      end if;
      select * into ex from public.workspace_cells where sheet_id = sid and row_id = cr and col_id = cc;
      if found and ex.last_seq > base
         and (ex.value is distinct from nv or ex.formula is distinct from nf or ex.style_id is distinct from ns) then
        insert into public.workspace_conflicts (document_id, op_id, actor_staff_id, kind, target, server_state, local_state)
          values (p_doc, gen_random_uuid(), p_staff, 'cell', jsonb_build_object('sheet_id', sid, 'r', cr, 'c', cc),
                  jsonb_build_object('value', ex.value, 'formula', ex.formula, 'style_id', ex.style_id, 'last_seq', ex.last_seq),
                  jsonb_build_object('value', nv, 'formula', nf, 'style_id', ns)) returning id into cid;
        confs := confs || jsonb_build_array(jsonb_build_object('conflict_id', cid, 'r', cr, 'c', cc, 'kind', 'cell'));
        continue;
      end if;
      insert into public.workspace_cells (sheet_id, row_id, col_id, value, formula, style_id, last_seq, updated_by)
        values (sid, cr, cc, nv, nf, ns, p_seq, p_user)
        on conflict (sheet_id, row_id, col_id) do update
          set value = excluded.value, formula = excluded.formula, style_id = excluded.style_id, last_seq = excluded.last_seq, updated_by = excluded.updated_by;
      eff := eff || jsonb_build_array(jsonb_build_object('r', cr, 'c', cc, 'value', nv, 'formula', nf, 'style_id', ns));
      n_applied := n_applied + 1;
    end loop;
    if n_applied > 0 then
      select count(*) into total from public.workspace_cells c join public.workspace_sheets s on s.id = c.sheet_id
        where s.document_id = p_doc and s.deleted_at is null and (c.value is not null or c.formula is not null or c.style_id is not null);
      if total > 50000 then raise exception 'a workbook can hold at most 50,000 filled cells' using errcode = 'WS001'; end if;
    end if;
    return jsonb_build_object('status', case when jsonb_array_length(confs) > 0 then 'conflict' else 'applied' end,
      'applied_cells', n_applied, 'conflicts', confs, 'effective', jsonb_build_object('sheet_id', sid, 'cells', eff));
  end if;

  if p_type in ('insert_rows', 'delete_rows', 'insert_cols', 'delete_cols') then
    kind_cols := p_type in ('insert_cols', 'delete_cols');
    maxn := case when kind_cols then 100 else 10000 end;
    unit := case when kind_cols then 'columns' else 'rows' end;
    sb := public.workspace_json_int(p_payload -> 'base_seq');
    if sb is not null and sb < sh.structure_seq and sh.structure_seq <= dh then
      insert into public.workspace_conflicts (document_id, op_id, actor_staff_id, kind, target, server_state, local_state)
        values (p_doc, gen_random_uuid(), p_staff, 'structure', jsonb_build_object('sheet_id', sid, 'op', p_type),
                jsonb_build_object('structure_seq', sh.structure_seq), jsonb_build_object('ids', p_payload -> 'ids')) returning id into cid;
      return jsonb_build_object('status', 'conflict', 'conflicts', jsonb_build_array(jsonb_build_object('conflict_id', cid, 'kind', 'structure')),
        'effective', p_payload);
    end if;
    new_order := case when kind_cols then sh.col_order else sh.row_order end;
    if jsonb_typeof(p_payload -> 'ids') is distinct from 'array' or jsonb_array_length(p_payload -> 'ids') not between 1 and 1000 then
      raise exception 'ids must be a list of 1 to 1000 ids' using errcode = 'WS001';
    end if;
    select array_agg(public.workspace_json_int(e)::int order by o) into ids from jsonb_array_elements(p_payload -> 'ids') with ordinality t(e, o);
    if array_position(ids, null) is not null or (select count(distinct x) from unnest(ids) x) <> cardinality(ids) or exists (select 1 from unnest(ids) x where x < 1) then
      raise exception 'ids must be distinct whole numbers' using errcode = 'WS001';
    end if;

    if p_type in ('insert_rows', 'insert_cols') then
      if exists (select 1 from unnest(ids) x where x < 1000) then raise exception 'new ids start at 1000 (1 to 999 belong to the first grid)' using errcode = 'WS001'; end if;
      if exists (select 1 from unnest(ids) x where x = any (new_order)) then raise exception 'one of those ids is already in use' using errcode = 'WS001'; end if;
      if exists (select 1 from public.workspace_cells c where c.sheet_id = sid and ((not kind_cols and c.row_id = any (ids)) or (kind_cols and c.col_id = any (ids)))) then
        raise exception 'one of those ids was used before and cannot be used again' using errcode = 'WS001';
      end if;
      if cardinality(new_order) + cardinality(ids) > maxn then
        raise exception 'that would be more than % %', maxn, unit using errcode = 'WS001';
      end if;
      if p_payload -> 'after' is null or p_payload -> 'after' = 'null'::jsonb then
        idx := 0;
      else
        anchor := public.workspace_json_int(p_payload -> 'after');
        idx := array_position(new_order, anchor);
        if anchor is null or idx is null then
          insert into public.workspace_conflicts (document_id, op_id, actor_staff_id, kind, target, local_state)
            values (p_doc, gen_random_uuid(), p_staff, 'structure', jsonb_build_object('sheet_id', sid, 'op', p_type, 'after', p_payload -> 'after'),
                    jsonb_build_object('ids', to_jsonb(ids))) returning id into cid;
          return jsonb_build_object('status', 'conflict', 'conflicts', jsonb_build_array(jsonb_build_object('conflict_id', cid, 'kind', 'structure')),
            'effective', p_payload);
        end if;
      end if;
      new_order := new_order[1:idx] || ids || new_order[idx + 1:];
    else
      select coalesce(array_agg(x order by o), '{}') into new_order from unnest(new_order) with ordinality t(x, o) where not (x = any (ids));
      if cardinality(new_order) < 1 then raise exception 'a sheet needs at least one % left', rtrim(unit, 's') using errcode = 'WS001'; end if;
      -- The cells are blanked, not removed: the empty row stays as a marker, so the id is never handed out again and a stale
      -- edit to it is still recognised. (Blank cells are invisible to browsers and not counted.)
      if kind_cols then
        update public.workspace_cells set value = null, formula = null, style_id = null, last_seq = p_seq, updated_by = p_user where sheet_id = sid and col_id = any (ids);
      else
        update public.workspace_cells set value = null, formula = null, style_id = null, last_seq = p_seq, updated_by = p_user where sheet_id = sid and row_id = any (ids);
      end if;
    end if;
    if kind_cols then update public.workspace_sheets set col_order = new_order, structure_seq = p_seq where id = sid;
    else update public.workspace_sheets set row_order = new_order, structure_seq = p_seq where id = sid; end if;
    return jsonb_build_object('status', 'applied', 'effective', p_payload);
  end if;

  if p_type = 'set_freeze' then
    -- frozen panes are layout (last writer wins): the first rows and columns that stay in view while the rest scrolls
    fr := public.workspace_json_int(p_payload -> 'frozen_rows');
    fcn := public.workspace_json_int(p_payload -> 'frozen_cols');
    if fr is null or fcn is null or fr not between 0 and 20 or fcn not between 0 and 10 then
      raise exception 'frozen rows are 0 to 20 and frozen columns 0 to 10' using errcode = 'WS001';
    end if;
    if fr >= cardinality(sh.row_order) or fcn >= cardinality(sh.col_order) then
      raise exception 'at least one row and one column must stay unfrozen' using errcode = 'WS001';
    end if;
    update public.workspace_sheets set frozen_rows = fr, frozen_cols = fcn where id = sid;
    return jsonb_build_object('status', 'applied', 'effective', jsonb_build_object('sheet_id', sid, 'frozen_rows', fr, 'frozen_cols', fcn));
  end if;

  if p_type = 'resize' then
    -- sizes are last-writer-wins (they are layout, not content); ids that no longer exist are ignored
    for k in select unnest(array['rows', 'cols']) loop
      v := p_payload -> k;
      if v is null then continue; end if;
      if jsonb_typeof(v) <> 'object' or (select count(*) from jsonb_object_keys(v)) > 500 then raise exception 'sizes must be an object of at most 500 entries' using errcode = 'WS001'; end if;
      sizes := case when k = 'rows' then sh.row_sizes else sh.col_sizes end;
      for item in select jsonb_build_object('k', e.key, 'v', e.value) from jsonb_each(v) e loop
        if (item ->> 'k') !~ '^[0-9]{1,10}$' then raise exception 'a size is keyed by a row or column id' using errcode = 'WS001'; end if;
        if item -> 'v' = 'null'::jsonb then
          sizes := sizes - (item ->> 'k');
        elsif public.workspace_json_int(item -> 'v') between 10 and 2000 then
          if ((item ->> 'k')::bigint) = any (case when k = 'rows' then sh.row_order else sh.col_order end) then
            sizes := sizes || jsonb_build_object(item ->> 'k', item -> 'v');
          end if;
        else
          raise exception 'a size is 10 to 2000 (or null to reset)' using errcode = 'WS001';
        end if;
      end loop;
      if k = 'rows' then update public.workspace_sheets set row_sizes = sizes where id = sid;
      else update public.workspace_sheets set col_sizes = sizes where id = sid; end if;
    end loop;
    return jsonb_build_object('status', 'applied', 'effective', p_payload);
  end if;

  raise exception 'the operation % is not available yet', p_type using errcode = 'WS001';
end $$;
