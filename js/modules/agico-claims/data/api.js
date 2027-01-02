// AGICO's only door to Supabase. Reads come from tables under RLS; writes are RPCs.
import { db } from '../../../core/supabase.js';

const PAGE = 500;
async function all(makeQuery) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await makeQuery().range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}
const ok = ({ data, error }) => {
  if (error) throw error;
  return data ?? [];
};

export const listClaims = () =>
  all(() => db().from('agico_claims').select('*').order('claim_date', { ascending: false }).order('claim_no', { ascending: false }));
// Written only from the portal claim files (agico_portal_file_save); readable with agico.view.
export const listPortalStatuses = () =>
  all(() => db().from('agico_portal_status').select('claim_no,portal_account,portal_status,cheque_no,checked_at').order('claim_no'));
export const listEmails = () =>
  all(() =>
    db()
      .from('agico_emails')
      .select('message_id,claim_id,subject,sent_at,kind,status,error,created_at')
      .order('sent_at', { ascending: false })
      .order('message_id'),
  );
export const listDocuments = () => all(() => db().from('agico_documents').select('id,message_id,file_name').order('id'));
export const history = async (claimId) =>
  ok(
    await db()
      .from('agico_revisions')
      .select('id,field,old_value,new_value,reason,changed_at')
      .eq('claim_id', claimId)
      .order('id', { ascending: false })
      .limit(50),
  );
export const correct = async (claimId, fields, reason) =>
  ok(await db().rpc('agico_claim_correct', { p_claim: claimId, p_changes: fields, p_reason: reason }));
export const markReviewed = async (claimIds, emailIds) =>
  ok(await db().rpc('agico_mark_reviewed', { p_claims: claimIds, p_emails: emailIds }));
// In parts, so a large file does not make one very large request.
export async function savePortalRows(rows) {
  const total = { saved: 0, kept: 0 };
  for (let from = 0; from < rows.length; from += PAGE) {
    const part = ok(await db().rpc('agico_portal_file_save', { p_rows: rows.slice(from, from + PAGE) }));
    total.saved += part.saved;
    total.kept += part.kept;
  }
  return total;
}
