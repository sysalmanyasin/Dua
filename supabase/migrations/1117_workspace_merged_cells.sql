-- Workspace 1117: merged cells. A merge is stored as one style key on the top left cell: "span": [rows, columns].
-- Only the style validator changes: it now accepts that key. Fix-forward: the function is the 1113 text plus the two lines
-- for span (same signature, so the table constraint and the callers keep working).
create or replace function public.workspace_style_valid(p jsonb) returns boolean
language plpgsql immutable set search_path = public as $$
declare k text; b jsonb; side text; nf jsonb;
begin
  if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text) > 500 then return false; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('weight', 'size', 'color', 'bg', 'borders', 'halign', 'valign', 'numfmt', 'italic', 'underline', 'strike', 'wrap', 'font', 'span') then return false; end if;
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
  if p ? 'span' then
    if jsonb_typeof(p -> 'span') is distinct from 'array' then return false; end if;
    if jsonb_array_length(p -> 'span') <> 2
       or not coalesce(public.workspace_json_int(p -> 'span' -> 0) between 1 and 100, false)
       or not coalesce(public.workspace_json_int(p -> 'span' -> 1) between 1 and 100, false)
       or (p -> 'span') = '[1, 1]'::jsonb then return false; end if;
  end if;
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
-- same grants as before: an internal validator, not callable from the browser
revoke all on function public.workspace_style_valid(jsonb) from public, anon, authenticated;
