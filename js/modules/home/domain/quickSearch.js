// Home "Quick product search": what to show, and who may see it. No database, no DOM.
// Matching and ranking are the shared product search (filterAndRank over SEARCH_FIELDS, js/shared/search.js); nothing is re-implemented here.
import { filterAndRank, SEARCH_FIELDS } from '../../../shared/search.js';

export const QUICK_RESULTS = 8; // suggestions shown while typing; Inventory has the full list

const has = (perms, name) => Array.isArray(perms) && perms.includes(name);

/** Home search is for people who may search inventory. Everyone else gets nothing: no field, no download. */
export const canQuickSearch = (perms) => has(perms, 'inventory.search');
/** Sales figures are for people who may view inventory reports. The product copy on the phone only holds them for these people. */
export const canSeeSales = (perms) => has(perms, 'inventory.view');

/** The best matches for what was typed: { total, items }. A blank query matches nothing (Home stays quiet until the person types). */
export function quickSearch(products, query, limit = QUICK_RESULTS) {
  const q = String(query ?? '').trim();
  if (!q || !Array.isArray(products) || products.length === 0) return { total: 0, items: [] };
  const found = filterAndRank(products, q, SEARCH_FIELDS);
  return { total: found.length, items: found.slice(0, limit) };
}

const text = (v) => String(v ?? '').trim();
const count = (v) => Number(v) || 0;

/**
 * The fields Home shows for one product. Built field by field, never by copying the whole row, so a field nobody listed
 * here cannot leak. `sales` is null unless the person holds inventory.view.
 */
export function productDetails(product, perms) {
  if (!product) return null;
  const details = {
    code: text(product.code),
    name: text(product.name),
    generic: text(product.generic),
    company: text(product.company),
    supplier: text(product.supplier),
    qty: count(product.qty),
    price: count(product.price),
    sales: null,
  };
  if (canSeeSales(perms)) {
    details.sales = { n30: count(product.n30), n90: count(product.n90), lastSold: text(product.sold) || null };
  }
  return details;
}
