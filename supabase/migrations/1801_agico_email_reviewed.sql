-- AGICO Claims: a person can close a held or failed e-mail after reading it. The e-mail stays in the records.

create function public.agico_email_reviewed(p_message text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.has_perm('agico.edit') then raise exception 'not allowed' using errcode = '42501'; end if;
  -- 'ignored' is final: the mailbox script does not send it again. A second press changes nothing.
  update public.agico_emails set status = 'ignored' where message_id = p_message and status in ('review', 'failed');
  if found then
    perform public.log_activity('agico.email_reviewed', 'agico_emails', p_message, null, '{}'::jsonb, null);
  end if;
end $$;

revoke all on function public.agico_email_reviewed(text) from public, anon, authenticated;
grant execute on function public.agico_email_reviewed(text) to authenticated;
