// iPhone attendance, the owner's view (migration 1406, docs/IPHONE_ATTENDANCE_DESIGN.md). Pure wording and rules; no DOM, no network.
// What Dua can KNOW about an iPhone is limited (iOS does not tell it whether an automation is still on or location is still allowed),
// so every line says whether the server saw it (verified) or the employee only said so.
import { agoText } from './attendance.js';

// status comes from the database (mgmt_attendance_phones), strongest first.
const STATUS = {
  working: { text: 'Working', tone: 'ok', order: 5 },
  confirmed: { text: 'Automations confirmed by the employee', tone: 'ok', order: 4 },
  tested: { text: 'Tested at the pharmacy', tone: 'warn', order: 3 },
  set_up: { text: 'Phone set up, not tested', tone: 'warn', order: 2 },
  waiting: { text: 'Waiting for the phone', tone: 'plain', order: 1 },
  revoked: { text: 'Revoked', tone: 'warn', order: 0 },
  not_set_up: { text: 'Not set up', tone: 'plain', order: -1 },
};
export const iosStatusInfo = (status) => STATUS[status] ?? { text: 'Not set up', tone: 'plain', order: -1 };

const ISSUE = {
  needs_login: { text: 'Needs a Dua login first (Users & Access).', blocks: true },
  needs_check_in_right: { text: 'Needs the check-in right first (Users & Access).', blocks: true },
  code_expired: { text: 'The setup code ran out before it was used. Make a new one.' },
  not_tested: { text: 'Not tested at the pharmacy yet.' },
  not_confirmed: { text: 'The employee has not confirmed the two automations yet.' },
  no_events_7d: { text: 'No event for 7 days. A day off looks the same as a broken setup, so ask them.' },
  key_refused: { text: 'A key was refused in the last 7 days: the phone key may have been copied.', bad: true },
};

// Once real events arrive the setup is proven by use, so "not tested / not confirmed" no longer matter.
export function iosIssues(person) {
  const proven = person?.status === 'working';
  return (person?.issues ?? [])
    .filter((c) => ISSUE[c] && !(proven && (c === 'not_tested' || c === 'not_confirmed')))
    .map((code) => ({ code, text: ISSUE[code].text, blocks: Boolean(ISSUE[code].blocks), bad: Boolean(ISSUE[code].bad) }));
}

// Facts, each marked as seen by the server or only said by the employee. The last line is always true and always unknown.
export function iosFacts(person) {
  const d = person?.device;
  const facts = [];
  if (d?.active) {
    if (d.test_ok_at) facts.push('Tested at the pharmacy (verified)');
    if (d.confirmed_at) facts.push('Automations confirmed (the employee’s word)');
    if (d.first_event_at) facts.push('Real events received (verified)');
  }
  return facts;
}

export const FIRST_NAME = (name) =>
  String(name ?? '')
    .trim()
    .split(/\s+/)[0] || 'the employee';

// Why a code cannot be made for this person right now, or null.
export function codeBlocker(person) {
  return iosIssues({ ...person, status: 'x' }).find((i) => i.blocks)?.text ?? null;
}

// People that need a look: a key refused, a code that ran out, never tested, or silent for a week. Not "waiting" (still in time).
const LOOK = new Set(['key_refused', 'code_expired', 'not_tested', 'no_events_7d']);
export const needsLook = (person) => iosIssues(person).some((i) => LOOK.has(i.code));

// Sorted for the owner: people that need a look first, then by how far setup got (waiting and half-done before finished), then by name.
export function iosRows(phones, nowMs = Date.now()) {
  return (phones?.people ?? [])
    .map((p) => {
      const info = iosStatusInfo(p.status);
      const issues = iosIssues(p);
      return {
        ...p,
        info,
        issues,
        look: needsLook(p),
        blocker: codeBlocker(p),
        facts: iosFacts(p),
        last: p.device?.active && p.device.last_event_at ? `Last activity ${agoText(p.device.last_event_at, nowMs)}` : '',
        active: Boolean(p.device?.active),
      };
    })
    .sort(
      (a, b) =>
        Number(b.look) - Number(a.look) ||
        Number(Boolean(a.blocker)) - Number(Boolean(b.blocker)) ||
        a.info.order - b.info.order ||
        String(a.name).localeCompare(String(b.name)),
    );
}

export function iosSummary(phones) {
  const people = phones?.people ?? [];
  const live = people.filter((p) => p.device?.active).length;
  const waiting = people.filter((p) => p.status === 'waiting').length;
  const look = people.filter(needsLook).length;
  const parts = [`${live} iPhone${live === 1 ? '' : 's'} set up`];
  if (waiting) parts.push(`${waiting} waiting for the phone`);
  parts.push(look ? `${look} need${look === 1 ? 's' : ''} a look` : 'none need a look');
  return parts.join(' · ');
}

// "14:59" for the code's remaining time; "expired" when it has run out.
export function countdownText(expiresIso, nowMs = Date.now()) {
  const left = Math.floor((Date.parse(expiresIso ?? '') - nowMs) / 1000);
  if (!Number.isFinite(left) || left <= 0) return 'expired';
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}

// The link the QR code holds. The code travels in the part after "#", which a browser never sends to any server.
export const enrolUrl = (origin, token) => `${String(origin).replace(/\/+$/, '')}/enrol.html#t=${token}`;

// A QR code as an SVG picture (black on white with the quiet border a scanner needs), from isDark(row, col) and the side length.
export function qrSvg(isDark, count, margin = 4) {
  const side = count + margin * 2;
  let d = '';
  for (let r = 0; r < count; r++) {
    let c = 0;
    while (c < count) {
      if (!isDark(r, c)) {
        c++;
        continue;
      }
      let end = c;
      while (end < count && isDark(r, end)) end++;
      d += `M${c + margin} ${r + margin}h${end - c}v1h-${end - c}z`;
      c = end;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges"><rect width="${side}" height="${side}" fill="#fff"/><path fill="#000" d="${d}"/></svg>`;
}
export const svgDataUri = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

// Plain wording for what the database says when a code cannot be made or a phone cannot be revoked.
export function enrolErrorText(err) {
  const m = String(err?.message ?? '');
  if (/no_login/.test(m)) return 'This person has no Dua login yet. Create one in Users & Access first.';
  if (/login_disabled/.test(m)) return 'Their login is switched off.';
  if (/no_check_in_right/.test(m)) return 'They do not have the check-in right. Give it in Users & Access first.';
  if (/already_has_phone/.test(m)) return 'They already have an iPhone. Use Replace phone instead.';
  if (/unknown device/.test(m)) return 'That phone is no longer active. Reload the page.';
  if (/not allowed/.test(m)) return 'Not allowed. Owner changes need the authenticator code: sign in with it and try again.';
  return m || 'That did not work. Check your connection and try again.';
}

export function validateDistances(arrive, leave) {
  const ok = (n) => Number.isInteger(n) && n >= 0 && n <= 500;
  return ok(arrive) && ok(leave) ? null : 'Both distances must be whole metres from 0 to 500.';
}

// A line of one phone's journal (mgmt_attendance_device_journal).
const REASON = {
  mock_location: 'fake location flagged',
  weak_signal: 'GPS signal too weak',
  no_place_set: 'no place set up',
  outside: 'not at the place',
  still_inside: 'still too close to the place',
  already_in: 'already checked in',
  not_in: 'was not checked in',
  older: 'a later record exists',
  stale: 'too old to use',
};
export function journalLine(e) {
  const what = e?.kind === 'out' ? 'Leaving' : 'Arrival';
  const outcome = { accepted: 'recorded', rejected: 'refused', ignored: 'not needed' }[e?.outcome] ?? 'unknown';
  const detail = [
    REASON[e?.reason] ?? '',
    e?.distance_m !== null && e?.distance_m !== undefined ? `${Math.round(Number(e.distance_m))} m from the place` : '',
    e?.accuracy_m !== null && e?.accuracy_m !== undefined ? `accuracy about ${Math.round(Number(e.accuracy_m))} m` : 'no accuracy sent',
  ].filter(Boolean);
  return {
    label: `${what} ${outcome}`,
    detail: detail.join(' · '),
    tone: e?.outcome === 'accepted' ? 'ok' : e?.outcome === 'rejected' ? 'warn' : 'plain',
    at: e?.event_at,
  };
}
