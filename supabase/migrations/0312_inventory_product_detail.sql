-- 0312 (Inventory lookup app): inventory_product_detail(p_code text) returns jsonb.
-- One product's full detail for the Dua Inventory Android lookup app. The app's login may read only some columns of
-- inventory_products directly (column-level grants), so this function returns them on its behalf. Read only; changes no data.
--  * Needs `inventory.search`; anything else is refused with 42501.
--  * Returns null when the code is unknown or the product is deactivated.
--  * Product fields (code, name, generic, company, supplier, qty, price, pack size, dates, tax) go to every `inventory.search` holder.
--  * The sales figures (net quantity and sales value, incl. and excl. tax, for today / 30 / 60 / 90 days) are added only when the
--    caller also holds `inventory.view`, the same permission inventory_changes_sales() and inventory_cover_summary() use.
--  * Not callable by anon or public; granted to authenticated only.
create or replace function public.inventory_product_detail(p_code text)
returns jsonb
language plpgsql stable security definer
set search_path to 'public','pg_temp'
as $$
declare r public.inventory_products%rowtype; v_sales boolean; o jsonb;
begin
  if not public.has_perm('inventory.search') then raise exception 'not allowed' using errcode='42501'; end if;
  select * into r from public.inventory_products where code = p_code and active limit 1;
  if not found then return null; end if;
  v_sales := public.has_perm('inventory.view');
  o := jsonb_build_object(
    'code', r.code, 'name', r.name, 'generic', r.generic, 'company', r.company, 'supplier', r.supplier,
    'qty', r.qty, 'price', r.price, 'conversion_factor', r.conversion_factor,
    'creation_date', r.creation_date, 'last_receive_date', r.last_receive_date, 'last_sale_date', r.last_sale_date,
    'tax_percent', r.tax_percent, 'is_taxable', r.is_taxable, 'pack_valid', r.pack_valid);
  if v_sales then
    o := o || jsonb_build_object(
      'net_qty_today', r.net_qty_today, 'net_qty_30_days', r.net_qty_30_days, 'net_qty_60_days', r.net_qty_60_days, 'net_qty_90_days', r.net_qty_90_days,
      'sale_value_incl_tax_today', r.sale_value_incl_tax_today, 'sale_value_incl_tax_30_days', r.sale_value_incl_tax_30_days,
      'sale_value_incl_tax_60_days', r.sale_value_incl_tax_60_days, 'sale_value_incl_tax_90_days', r.sale_value_incl_tax_90_days,
      'sale_value_excl_tax_today', r.sale_value_excl_tax_today, 'sale_value_excl_tax_30_days', r.sale_value_excl_tax_30_days,
      'sale_value_excl_tax_60_days', r.sale_value_excl_tax_60_days, 'sale_value_excl_tax_90_days', r.sale_value_excl_tax_90_days);
  end if;
  return o;
end $$;
revoke all on function public.inventory_product_detail(text) from public, anon;
grant execute on function public.inventory_product_detail(text) to authenticated;
