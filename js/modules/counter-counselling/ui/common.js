import { log } from '../../../core/logger.js';

export const SELECTED_COMPANY_KEY = 'dua.counter-counselling.company';
export const newKey = () => crypto.randomUUID();

// Plain words for the person; raw database text never reaches the screen. Messages for code 22023 are written by our own functions.
export function friendlyError(e, fallback = 'Something went wrong. Please try again.') {
  log.error?.('counter-counselling', e);
  if (e?.code === '42501') return 'You do not have permission to do that.';
  if (e?.code === '23505') return 'That already exists (same company name, or the company already has a visit that day).';
  if (e?.code === '22023' && e.message) return e.message.charAt(0).toUpperCase() + e.message.slice(1) + '.';
  return fallback;
}

export const statusWords = {
  upcoming: '○ Upcoming',
  completed: '✓ Completed',
  cancelled: '✕ Cancelled',
  pending: '○ Pending',
  checked_in: '✓ Checked in',
  missed: '▲ Missed',
};
