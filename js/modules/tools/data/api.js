// The only file in this module that talks to Supabase.
import { changePassword } from '../../../core/auth.js';
import { callAdminFunction, db } from '../../../core/supabase.js';
import { loadLayout, saveLayout } from '../../../shared/navLayoutStore.js';

// Owner changes their own password (checks the current one first).
export { changePassword };

// Everything the Tools tab shows (null for anyone who is not the owner with the second factor).
export async function toolsOverview() {
  const { data, error } = await db().rpc('tools_overview');
  if (error) throw error;
  return data;
}
// Asks the server to start the restore test (it runs on GitHub and reports its result back to the backup records).
// Returns { ok, status, body } and never throws: the page turns it into one plain sentence.
export const startRestoreDrill = () => callAdminFunction('restore-drill', {});
export async function ackNotification(id) {
  const { error } = await db().rpc('notifications_ack', { p_id: id });
  if (error) throw error;
}

// The shared menu layout (settings key nav_layout). Saving needs settings.manage and a reason; the store checks the value first.
export const loadMenuLayout = () => loadLayout(db());
export const saveMenuLayout = (layout, reason) => saveLayout(db(), layout, reason);

// The Windows desktop widget (migration 1701). The owner pairs a PC with a one-time code and can revoke it. The code is shown ONCE.
export async function listWindowsWidgets() {
  const { data, error } = await db().rpc('win_widget_list');
  if (error) throw error;
  return data ?? [];
}
export async function createWindowsWidgetCode(label) {
  const { data, error } = await db().rpc('win_widget_pair_create', { p_label: label });
  if (error) throw error;
  return data;
}
export async function revokeWindowsWidget(id, reason) {
  const { error } = await db().rpc('win_widget_revoke', { p_id: id, p_reason: reason });
  if (error) throw error;
}
