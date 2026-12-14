// The only file in the Inventory module that talks to Supabase. Phones never read the products table directly:
// they read the changed-rows feed (docs/modules/inventory-sync-design.md). Every call that can return rows carries a limit.
import { db } from '../../../core/supabase.js';

export const PAGE = 1000; // the database also caps a page at 1,000 entries (decision INV-16)

async function call(name, args) {
  const { data, error } = await db().rpc(name, args);
  if (error) throw error;
  return data;
}

/**
 * One page of the changed-rows feed. `full` says "I am building a first copy": the server then skips its purge-point check
 * (migration 0314). Until that migration is applied the server does not know the argument (PGRST202), so the call is repeated
 * without it, which behaves exactly as before.
 */
async function pageCall(name, since, full) {
  const args = { p_since: since, p_limit: PAGE };
  if (!full) return call(name, args);
  try {
    return await call(name, { ...args, p_full: true });
  } catch (e) {
    if (e?.code !== 'PGRST202') throw e;
    return call(name, args);
  }
}

/** One row (counters, active count, last checked time) or null when nothing has ever been synced. */
export async function latestSync() {
  const rows = await call('inventory_latest_sync');
  return rows?.[0] ?? null;
}

/** Stock group: { reset, cols, rows, removed, next, done, seq, activeCount }. Needs inventory.search. */
export const changesStock = (since, full = false) => pageCall('inventory_changes_stock', since, full);

/** Sales group, same shape. Needs inventory.view. */
export const changesSales = (since, full = false) => pageCall('inventory_changes_sales', since, full);

/** Units already on their way to this branch: { code: packs }. Needs inventory.view. */
export async function inTransit() {
  const rows = await call('inventory_in_transit', { p_limit: 2000 });
  return Object.fromEntries((rows ?? []).map((r) => [r.code, r.packs]));
}

/** Products the stock feed no longer lists, newest first: [{ code, name, company, qty, price, deactivated_at, ... }]. Needs inventory.view. */
export const deactivatedProducts = (offset = 0) => call('inventory_deactivated', { p_limit: 2000, p_offset: offset });

/** The four Home numbers as the database computes them. Needs inventory.view. */
export const coverSummary = () => call('inventory_cover_summary');

/** The shared Excess Working state: { retained: [{ name_key, name }], settings: { misc, ho_value, updated_at } | null }. */
export async function excessState() {
  const [retained, settings] = await Promise.all([
    db().from('inventory_excess_retained').select('name_key,name').order('name_key').limit(2000),
    db().from('inventory_excess_settings').select('misc,ho_value,updated_at').maybeSingle(),
  ]);
  if (retained.error) throw retained.error;
  if (settings.error) throw settings.error;
  return { retained: retained.data ?? [], settings: settings.data };
}
export const setRetained = (name, on) => call('inventory_excess_retain_set', { p_name: name, p_on: on });
export const saveExcessSettings = (misc, hoValue) => call('inventory_excess_settings_set', { p_misc: misc, p_ho_value: hoValue });

/** The last sync runs, newest first (owner only: inventory.sync). */
export async function syncHistory() {
  const { data, error } = await db()
    .from('inventory_sync_log')
    .select(
      'synced_at,status,result,item_count,added_count,changed_count,removed_count,unchanged_count,skipped_blank,duplicate_count,error,source',
    )
    .order('synced_at', { ascending: false })
    .limit(40);
  if (error) throw error;
  return data ?? [];
}

/**
 * Ask the shop computer for a stock update now (the same full read and upload as the hourly one). The id is made by the screen, so
 * sending it twice stores it once. Needs inventory.sync; the database refuses it when on-demand updates are off (55000), when one was
 * made in the last 5 minutes (53400) or when the person lacks the permission (42501).
 */
export const requestStockUpdate = (id) => call('gw_request_create', { p_id: id, p_query_id: 'stock_refresh', p_params: {} });

/** Where that request stands: { status: queued | running | done | failed | expired, error }. */
export const stockUpdateStatus = (id) => call('gw_request_get', { p_id: id });

/**
 * The Dropbox route: read the file in Dropbox now. The Sync screen offers it only while Dropbox is the source of the stock data,
 * because under the Gateway it would put an older Dropbox file over newer data. Needs inventory.sync.
 */
export async function syncNow(body = {}) {
  const { data, error } = await db().functions.invoke('sync-inventory-from-dropbox', { body });
  if (!error) return { ok: true, ...(data ?? {}) };
  const res = error.context;
  if (res && typeof res.json === 'function') {
    const answer = await res.json().catch(() => ({}));
    return { ok: false, status: res.status, ...answer };
  }
  return { ok: false, status: 0, error: error.message };
}
