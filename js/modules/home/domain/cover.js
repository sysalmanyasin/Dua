// Pure presentation helpers for the Home command centre. The shell supplies permission-filtered modules.
import { alertLabel } from '../../../shared/alerts.js';
import { dateNice } from '../../sales/domain/checklist.js';

export function greeting(hourPkt) {
  if (hourPkt < 5) return 'Good night';
  if (hourPkt < 12) return 'Good morning';
  if (hourPkt < 17) return 'Good afternoon';
  return 'Good evening';
}

export const hourInPkt = (now = new Date()) =>
  Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Karachi',
      hour: '2-digit',
      hour12: false,
    }).format(now),
  ) % 24;

const pct = (now, before) => (before > 0 ? ((now - before) / before) * 100 : null);

// Home writes money one way: ₨ and a whole-rupee figure, a negative in brackets (no minus sign). Unreadable is 0.
const WHOLE = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
export function homeMoney(v) {
  const n = Math.round(Number(v) || 0);
  const body = `₨ ${WHOLE.format(Math.abs(n))}`;
  return n < 0 ? `(${body})` : body;
}

// A change in per cent: +58.6% for a gain, (7.8%) for a loss, 0% for none, nothing when there is nothing to compare with. No arrows.
export function pctChange(v) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '';
  const r = Math.round(Number(v) * 10) / 10;
  return r > 0 ? `+${r.toFixed(1)}%` : r < 0 ? `(${Math.abs(r).toFixed(1)}%)` : '0%';
}

// A figure of more than 12 characters steps down one size, so a 9-digit amount (or a bracketed 8-digit one) still fits a 390 px phone
// while an ordinary month total (₨ 3,171,201) is never set smaller than the day's figure beside it.
export const figureClass = (text) => (String(text).length > 12 ? 'is-long' : '');

// Text the database writes ("... by Rs 12,345.") is shown with the rupee sign Home uses everywhere else.
export const rupeeText = (text) => String(text ?? '').replace(/\bRs\.? (?=\d)/g, '₨ ');

// Cards appear only when the database summary contains data for this person's permissions.
export function buildKpis(summary, perms = []) {
  const s = summary?.sales;
  if (!s) return [];

  const cards = [];
  const lastDayHref = perms.includes('sales.view_last_day') ? '#/sales/yesterday' : perms.includes('sales.view_history') ? '#/sales' : null;
  if (s.last_day) {
    cards.push({
      id: 'latest',
      label: 'Latest sale',
      value: Number(s.last_day.total),
      date: s.last_day.date,
      diff: s.last_day.has_comp === true ? Number(s.last_day.diff) : null,
      href: lastDayHref,
    });
  }

  if (s.mtd) {
    const total = Number(s.mtd.total);
    cards.push({
      id: 'mtd',
      label: 'This month so far',
      value: total,
      days: s.mtd.days,
      vsLastYear: pct(total, Number(s.mtd.last_year_total)),
      month: s.month,
      href: perms.includes('sales.view_history') ? '#/sales' : null,
    });

    if (s.target) {
      const target = Number(s.target);
      cards.push({
        id: 'target',
        label: 'Monthly target',
        target,
        value: total,
        pct: Math.min(100, Math.round((total / target) * 100)),
        remaining: Math.max(0, target - total),
        href: perms.includes('sales.view_history') ? '#/sales/report' : null,
      });
    }
  }

  if (s.last_day && s.last_day.customers !== undefined && s.last_day.customers !== null) {
    cards.push({
      id: 'customers',
      label: 'Customers (last day)',
      value: Number(s.last_day.customers),
      date: s.last_day.date,
    });
  }

  return cards;
}

export function buildStockCards(cover) {
  if (!cover || typeof cover !== 'object') return [];

  const n = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
  const part = (value) => ({ count: n(value?.count), value: n(value?.value) });
  const reorder = part(cover.reorder);
  const notSold = part(cover.notSold);
  const excess = part(cover.excess);

  const negative =
    cover.negative && typeof cover.negative === 'object'
      ? [
          {
            id: 'negative',
            label: 'Negative stock',
            ...part(cover.negative),
            sub: 'below zero, at selling price',
            href: '#/inventory/health',
          },
        ]
      : [];

  return [
    {
      id: 'stock',
      label: 'Stock value',
      value: n(cover.stockValue),
      sub: 'at selling price',
      href: '#/inventory/health',
    },
    {
      id: 'reorder',
      label: 'To reorder',
      value: reorder.value,
      count: reorder.count,
      sub: 'to buy up to 30 days',
      href: '#/inventory/reorder',
    },
    {
      id: 'notsold',
      label: 'Not selling',
      value: notSold.value,
      count: notSold.count,
      sub: 'whole packs, 60 days',
      href: '#/inventory/ledger',
    },
    {
      id: 'excess',
      label: 'Excess',
      value: excess.value,
      count: excess.count,
      sub: '200+ days of cover',
      href: '#/inventory/excess',
    },
    ...negative,
  ];
}

export function buildAlertItems(alerts, perms) {
  if (!alerts || !Array.isArray(alerts.items)) return [];

  const out = alerts.items.map((notification) => {
    const what = alertLabel(notification.kind);
    const note = notification.status === 'failed' ? 'the alert could not be delivered' : 'the alert has not been sent yet';

    return {
      id: `alert-${notification.id}`,
      text: `${what} (${note})`,
      action: perms.includes('notifications.view') && perms.includes('tools.view') ? { label: 'Review', href: '#/tools' } : null,
    };
  });

  const more = Number(alerts.failed ?? 0) + Number(alerts.stuck ?? 0) - out.length;
  if (more > 0) {
    out.push({
      id: 'alert-more',
      text: `${more} more alert${more === 1 ? '' : 's'} need a look`,
      action: null,
    });
  }

  return out;
}

export function buildAttention(summary, perms, hourPkt, alerts = null) {
  const items = buildAlertItems(alerts, perms);
  const can = (permission) => perms.includes(permission);
  const sales = summary?.sales;

  for (const day of sales?.missing_days ?? []) {
    items.push({
      id: `missing-${day}`,
      text: `Sales for ${dateNice(day)} have not been entered`,
      action: can('sales.enter') || can('sales.edit') ? { label: 'Add entry', href: '#/sales/entry', handoff: day } : null,
    });
  }

  if (summary?.checklist && summary.checklist.today_exists === false && hourPkt >= 16 && can('checklist.fill')) {
    items.push({
      id: 'checklist',
      text: "Today's check list has not been started",
      action: { label: 'Open check list', href: '#/sales/checklist' },
    });
  }

  if (sales && sales.mtd && !sales.target && can('targets.manage') && can('sales.view_history')) {
    items.push({
      id: 'target',
      text: 'No sales target is set for this month',
      action: { label: 'Set target', href: '#/sales/report' },
    });
  }

  return items;
}

export function buildTiles(modules) {
  return modules
    .filter((module) => module.id !== 'home')
    .map((module) => ({
      id: module.id,
      title: module.title,
      icon: module.icon,
      blurb: module.blurb ?? '',
      pages: module.routes
        .filter((route) => route.title)
        .map((route) => ({
          title: route.title,
          desc: route.desc ?? '',
          href: `#${route.path}`,
        })),
    }))
    .filter((group) => group.pages.length);
}
