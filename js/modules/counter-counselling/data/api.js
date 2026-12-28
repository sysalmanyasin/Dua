// Counter Counselling's only door to Supabase. Reads come from tables under RLS; every write is an RPC.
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

export const listCompanies = () =>
  all(() =>
    db()
      .from('counselling_companies')
      .select('id,name,representative_name,whatsapp_number,active,created_at,updated_at')
      .order('name')
      .order('id'),
  );

// Optional filters: companyId, month (YYYY-MM-01), from / to (inclusive dates), status.
export const listAppointments = ({ companyId = null, month = null, from = null, to = null } = {}) =>
  all(() => {
    let q = db()
      .from('counselling_appointments')
      .select('id,company_id,scheduled_date,scheduled_month,shift,status,metadata,created_at,updated_at')
      .order('scheduled_date')
      .order('id');
    if (companyId) q = q.eq('company_id', companyId);
    if (month) q = q.eq('scheduled_month', month);
    if (from) q = q.gte('scheduled_date', from);
    if (to) q = q.lte('scheduled_date', to);
    return q;
  });

export const listCheckins = (appointmentIds = null) =>
  all(() => {
    let q = db().from('counselling_checkins').select('id,appointment_id,status,checked_in_at,reminder_status,updated_at').order('id');
    if (appointmentIds) q = q.in('appointment_id', appointmentIds);
    return q;
  });

export const listHistory = ({ companyId = null, appointmentIds = null } = {}) =>
  all(() => {
    let q = db()
      .from('counselling_history')
      .select('id,company_id,appointment_id,event_type,reminder_kind,reminder_for_date,detail,created_at')
      .order('created_at', { ascending: false })
      .order('id');
    if (companyId) q = q.eq('company_id', companyId);
    if (appointmentIds) q = q.in('appointment_id', appointmentIds);
    return q;
  });

const rpc = async (name, args) => {
  const { data, error } = await db().rpc(name, args);
  if (error) throw error;
  return data;
};
export const saveCompany = (company, key) => rpc('counselling_company_save', { p_company: company, p_key: key });
export const createAppointment = (companyId, date, shift, key) =>
  rpc('counselling_appointment_create', { p_company: companyId, p_date: date, p_shift: shift, p_key: key });
export const rescheduleAppointment = (id, date, shift, key) =>
  rpc('counselling_appointment_reschedule', { p_appointment: id, p_date: date, p_shift: shift, p_key: key });
export const cancelAppointment = (id, reason, key) =>
  rpc('counselling_appointment_cancel', { p_appointment: id, p_reason: reason ?? '', p_key: key });
export const recordCheckin = (id, key) => rpc('counselling_checkin_record', { p_appointment: id, p_key: key });
export const markMissed = (id, key) => rpc('counselling_checkin_mark_missed', { p_appointment: id, p_key: key });
export const prepareReminders = () => rpc('counselling_reminder_prepare', {});
export const markReminderSent = (id, kind, key) => rpc('counselling_reminder_mark_sent', { p_appointment: id, p_kind: kind, p_key: key });
export const listScheduleShares = (month) =>
  all(() =>
    db()
      .from('counselling_history')
      .select('id,company_id,detail,created_at')
      .eq('event_type', 'schedule_shared')
      .eq('detail->>month', month)
      .order('created_at', { ascending: false })
      .order('id'),
  );
export const markScheduleShared = (companyId, month, key) =>
  rpc('counselling_schedule_mark_shared', { p_company: companyId, p_month: month, p_key: key });
