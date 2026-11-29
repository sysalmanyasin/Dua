-- Invoice Desk: amounts are whole rupees only (owner decision, 29 Nov 2026; closes KI-2).
-- The amount in words no longer has a paisa clause, so a sub-rupee amount can no longer produce a word-less leading "Pakistani Rupees".
-- An amount with paisa is refused (22023) instead of being spelled wrongly. The guard trigger invoice_desk_amount_words_guard (1001) calls this
-- function on insert or update of grand_total or amount_words, so a save whose net payable has paisa is refused. Existing rows are not touched:
-- the trigger does not fire for them. CREATE OR REPLACE keeps the grants set by 1004 (no execute for PUBLIC or anon).
-- Keep in step with js/modules/invoice-desk/domain/amount-in-words.js.
create or replace function public.invoice_desk_amount_words(p_amount numeric)
returns text language plpgsql immutable strict set search_path = public as $$
declare
  v_rupees bigint;
  v_crore integer;
  v_lakh integer;
  v_thousand integer;
  v_remainder integer;
  v_result text := '';
begin
  if p_amount < 0 or p_amount > 999999999 then
    raise exception 'amount out of range' using errcode = '22023';
  end if;
  if p_amount <> trunc(p_amount) then
    raise exception 'amount must be a whole number of rupees' using errcode = '22023';
  end if;
  v_rupees := p_amount::bigint;
  if v_rupees = 0 then return 'Zero Pakistani Rupees Only'; end if;
  v_crore := (v_rupees / 10000000)::integer;
  v_lakh := (v_rupees / 100000 % 100)::integer;
  v_thousand := (v_rupees / 1000 % 100)::integer;
  v_remainder := (v_rupees % 1000)::integer;
  if v_crore > 0 then v_result := public.invoice_desk_under_thousand(v_crore) || ' Crore'; end if;
  if v_lakh > 0 then v_result := concat_ws(' ', nullif(v_result,''), public.invoice_desk_under_thousand(v_lakh) || ' Lakh'); end if;
  if v_thousand > 0 then v_result := concat_ws(' ', nullif(v_result,''), public.invoice_desk_under_thousand(v_thousand) || ' Thousand'); end if;
  if v_remainder > 0 then v_result := concat_ws(' ', nullif(v_result,''), public.invoice_desk_under_thousand(v_remainder)); end if;
  return v_result || ' Pakistani Rupees Only';
end $$;
