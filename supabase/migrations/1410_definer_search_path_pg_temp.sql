-- 1410: close the temp-table shadowing gap in SECURITY DEFINER functions (security audit, finding 6).
--
-- Before: every SECURITY DEFINER function in public set `search_path = public` without pg_temp. PostgreSQL searches pg_temp FIRST for
-- relations unless it is listed explicitly, and signed-in users may create temp tables (TEMP on the database is granted to PUBLIC).
-- A function that named a table without `public.` could therefore be made to read a table the caller made. Proven on a scratch database
-- with invoice_desk_save_invoice: a planted temp table made the function return an id the caller chose.
-- Now: (1) invoice_desk_save_invoice names its tables as public.<table> (the only unqualified references the audit found), and
--      (2) every SECURITY DEFINER function in public that has search_path = public gets `public, pg_temp`, which puts pg_temp last.
-- Nothing else about any function changes: owners, bodies, grants and return types are untouched. Safe to re-run.

CREATE OR REPLACE FUNCTION public.invoice_desk_save_invoice(p_invoice jsonb, p_lines jsonb, p_key uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
declare
  v_id uuid;
  v_business text;
  v_template text;
  v_subtotal numeric(14,2);
  v_discount numeric(14,2);
  v_total numeric(14,2);
  v_line jsonb;
  v_count integer := 0;
  v_order integer := 0;
  v_qty numeric(14,3);
  v_price numeric(14,2);
  v_line_total numeric(14,2);
begin
  if auth.uid() is null or not public.has_perm('invoice_desk.manage') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_key is null then raise exception 'idempotency key required' using errcode = '22023'; end if;
  select invoice_id into v_id from public.invoice_desk_idempotency where idempotency_key = p_key;
  if v_id is not null then return v_id; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) < 1 or jsonb_array_length(p_lines) > 200 then
    raise exception 'invoice must contain 1 to 200 lines' using errcode = '22023';
  end if;
  v_business := p_invoice->>'business_id';
  v_template := p_invoice->>'template_id';
  if (v_business, v_template) not in (
    ('bs-mart','bs-mart-v1'),
    ('safari-book-land','safari-book-land-v1'),
    ('best-choice-store','best-choice-store-v1')
  ) then raise exception 'business and template do not match' using errcode = '22023'; end if;
  if coalesce(length(p_invoice->>'invoice_number'),0) not between 1 and 120 then
    raise exception 'invoice number is required' using errcode = '22023';
  end if;
  if coalesce(p_invoice->>'amount_words','') = '' then raise exception 'amount in words is required' using errcode = '22023'; end if;
  v_subtotal := 0;
  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_qty := (v_line->>'quantity')::numeric;
    v_price := (v_line->>'unit_price')::numeric;
    if v_qty <= 0 or v_price < 0 or coalesce(length(trim(v_line->>'description')),0) not between 1 and 500 then
      raise exception 'invalid invoice line' using errcode = '22023';
    end if;
    v_line_total := round(v_qty * v_price, 2);
    v_subtotal := v_subtotal + v_line_total;
  end loop;
  v_subtotal := round(v_subtotal,2);
  v_discount := coalesce((p_invoice->>'discount')::numeric,0);
  if v_discount < 0 or v_discount > v_subtotal then raise exception 'invalid discount' using errcode = '22023'; end if;
  if v_business <> 'best-choice-store' and v_discount <> 0 then
    raise exception 'discount is not supported by this template' using errcode = '22023';
  end if;
  v_total := v_subtotal - v_discount;
  insert into public.invoice_desk_invoices(
    business_id, invoice_number, invoice_date, template_id, template_version,
    subtotal, discount, grand_total, amount_words, printed_fields, created_by
  ) values (
    v_business, p_invoice->>'invoice_number', (p_invoice->>'invoice_date')::date,
    v_template, coalesce((p_invoice->>'template_version')::integer,1),
    v_subtotal, v_discount, v_total, p_invoice->>'amount_words',
    coalesce(p_invoice->'printed_fields','{}'::jsonb), auth.uid()
  ) returning id into v_id;
  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_order := v_order + 1;
    v_qty := (v_line->>'quantity')::numeric;
    v_price := (v_line->>'unit_price')::numeric;
    v_line_total := round(v_qty * v_price,2);
    insert into public.invoice_desk_lines(invoice_id, product_id, description, quantity, unit_price, line_total, display_order)
    values (v_id, nullif(v_line->>'product_id','')::uuid, trim(v_line->>'description'), v_qty, v_price, v_line_total, v_order);
  end loop;
  insert into public.invoice_desk_idempotency(idempotency_key, invoice_id, created_by)
    values (p_key, v_id, auth.uid());
  perform public.log_activity('invoice_desk.invoice_created','invoice_desk_invoices',v_id::text,null,
    jsonb_build_object('business_id',v_business,'invoice_number',p_invoice->>'invoice_number'),null);
  return v_id;
end $function$;

do $m$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prosecdef and p.prokind = 'f'
       and exists (select 1 from unnest(p.proconfig) c where c = 'search_path=public')
  loop
    execute format('alter function %s set search_path = public, pg_temp', r.sig);
  end loop;
end $m$;
