-- 0228_closing_audit_stock_permission: a narrow permission for the Closing inventory audit card.
--   * New permission closing.view_audit_stock: "See the stock of the closing audit codes only". It is granted to no role by default, so nobody
--     who could do a closing yesterday is changed today. Holders of inventory.search keep working exactly as before.
--   * closing_audit_preview() now accepts inventory.search OR closing.view_audit_stock. Everything else is unchanged: the person must still be
--     able to enter or correct closings, the numbers, the digest and the "not found" list are the same.
--   * The function used to read stock through inventory_balances(), which itself needs inventory.search. It now reads the active audit codes
--     straight from inventory_products (security definer, active rows only, name and quantity only), so the new permission opens those codes
--     and nothing else: no search, no price, no sales, no other product. closing_audit_verify() calls this function and needs no change.
--   * The new permission does NOT open inventory_search, inventory_balances, the product feed or the Inventory/Home screens. Those still need
--     inventory.search (and their own rules).
insert into public.permissions (key, description) values
  ('closing.view_audit_stock', 'See the stock of the closing audit codes only')
on conflict (key) do nothing;

create or replace function public.closing_audit_preview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_codes text[]; v_items jsonb; v_nf jsonb; v_asof timestamptz;
begin
  if not (public.has_perm('closing.enter_own') or public.has_perm('closing.correct')) then
    raise exception 'not allowed' using errcode = '42501', hint = 'not_allowed'; end if;
  if not (public.has_perm('inventory.search') or public.has_perm('closing.view_audit_stock')) then
    raise exception 'inventory not allowed' using errcode = '42501', hint = 'inventory_not_allowed'; end if;
  select array_agg(i.code order by i.sort, i.code) into v_codes from public.closing_audit_items i where i.active;
  if v_codes is null then raise exception 'no audit codes' using errcode = '22023', hint = 'no_audit_codes'; end if;
  with b as (
    select a.code, p.name, p.qty, (p.id is not null) as found, a.ord
    from unnest(v_codes) with ordinality as a(code, ord)
    left join lateral (
      select ip.id, ip.name, ip.qty from public.inventory_products ip
      where ip.code = a.code and ip.active order by ip.id limit 1
    ) p on true)
  select coalesce(jsonb_agg(jsonb_build_object('code', b.code, 'name', b.name, 'qty', b.qty) order by b.ord) filter (where b.found and b.qty <> 0), '[]'::jsonb),
         coalesce(jsonb_agg(to_jsonb(b.code) order by b.ord) filter (where not b.found), '[]'::jsonb)
  into v_items, v_nf from b;
  select st.last_checked_at into v_asof from public.inventory_sync_state st where st.id = 1;
  return jsonb_build_object('items', v_items, 'not_found', v_nf, 'codes_checked', array_length(v_codes, 1), 'data_as_of', v_asof,
                            'fetched_at', now(), 'digest', md5(v_items::text || '|' || v_nf::text));
end $$;

revoke all on function public.closing_audit_preview() from public, anon, authenticated;
grant execute on function public.closing_audit_preview() to authenticated;
