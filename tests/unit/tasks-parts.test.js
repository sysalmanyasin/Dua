// @vitest-environment jsdom
// The small pieces every Task Master screen is built from.
import { describe, expect, it } from 'vitest';
import { rateText } from '../../js/modules/tasks/domain/tasks.js';
import { dueTone, empty, ratePct, sectionHead, staffOptions, statusWord, sumLine, urgentWord } from '../../js/modules/tasks/ui/parts.js';

const dom = (h) => {
  const d = document.createElement('div');
  d.innerHTML = String(h);
  return d;
};
const task = (o = {}) => ({ status: 'assigned', overdue: false, dueOn: '2026-12-20', ...o });

describe('statusWord', () => {
  const cls = (s) => dom(statusWord(s)).querySelector('.status-word').className;
  it('uses the shared word with the tone the domain gives each state', () => {
    expect(cls('completed')).toContain('is-ok');
    expect(cls('returned')).toContain('is-bad');
    expect(cls('submitted')).toContain('is-attention');
    expect(cls('in_verification')).toContain('is-attention');
    expect(cls('assigned')).toContain('is-open');
    expect(cls('in_progress')).toContain('is-open');
  });
  it('leaves an unassigned or cancelled task plain grey', () => {
    expect(cls('created')).toBe('status-word');
    expect(cls('cancelled')).toBe('status-word');
  });
  it('says the state in words', () => {
    expect(dom(statusWord('returned')).textContent).toBe('Needs correction');
  });
});

describe('urgentWord', () => {
  it('is a plain word, not a red one', () => {
    const w = dom(urgentWord()).querySelector('.tk-urgent-word');
    expect(w.textContent).toBe('Urgent');
    expect(w.className).not.toMatch(/is-bad|is-attention/);
  });
});

describe('dueTone', () => {
  const today = '2026-12-16';
  it('is bad when overdue', () => expect(dueTone(task({ overdue: true }), today)).toBe('is-bad'));
  it('is soon when due within two days and still with the person', () => {
    expect(dueTone(task({ dueOn: '2026-12-16' }), today)).toBe('is-soon');
    expect(dueTone(task({ dueOn: '2026-12-18' }), today)).toBe('is-soon');
    expect(dueTone(task({ dueOn: '2026-12-19' }), today)).toBe('');
  });
  it('is quiet once work is handed in, finished or cancelled, and with no deadline', () => {
    for (const status of ['submitted', 'in_verification', 'completed', 'cancelled'])
      expect(dueTone(task({ status, dueOn: '2026-12-16' }), today)).toBe('');
    expect(dueTone(task({ dueOn: null }), today)).toBe('');
  });
});

describe('sectionHead and empty', () => {
  it('puts the count at the far end in the figure face', () => {
    const d = dom(sectionHead('Overdue', 3));
    expect(d.querySelector('h2.tk-head').textContent).toBe('Overdue3');
    expect(d.querySelector('.tk-fig').textContent).toBe('3');
  });
  it('shows no count when none is given', () => expect(dom(sectionHead('Team')).querySelector('.tk-fig')).toBeNull());
  it('an empty sentence is one plain paragraph', () =>
    expect(dom(empty('Nothing here.')).querySelector('p.tk-empty').textContent).toBe('Nothing here.'));
});

describe('sumLine', () => {
  it('is plain text with a figure', () => {
    const li = dom(sumLine('Overdue', 2)).querySelector('li');
    expect(li.className).toBe('tk-sumline');
    expect(li.textContent).toBe('Overdue2');
  });
  it('is a link when it has an address', () => {
    const a = dom(sumLine('Waiting', 1, { href: '#/tasks/verify' })).querySelector('a.tk-sumlink');
    expect(a.getAttribute('href')).toBe('#/tasks/verify');
  });
  it('is a button that carries its action and value', () => {
    const b = dom(sumLine('Sent back', 2, { act: 'filter', data: 'returned' })).querySelector('button.tk-sumlink');
    expect(b.dataset.act).toBe('filter');
    expect(b.dataset.status).toBe('returned');
  });
  it('turns the figure red only when it is bad and above zero', () => {
    expect(dom(sumLine('Overdue', 2, { tone: 'bad' })).querySelector('.tk-fig').className).toContain('is-bad');
    expect(dom(sumLine('Overdue', 0, { tone: 'bad' })).querySelector('.tk-fig').className).not.toContain('is-bad');
    expect(dom(sumLine('Done', 4)).querySelector('.tk-fig').className).not.toContain('is-bad');
  });
});

describe('staffOptions', () => {
  it('puts the blank choice first', () => {
    const o = [...dom(`<select>${staffOptions([{ id: 'a', name: 'Ayesha' }], 'Nobody yet')}</select>`).querySelectorAll('option')];
    expect(o.map((x) => x.textContent)).toEqual(['Nobody yet', 'Ayesha']);
    expect(o[0].value).toBe('');
  });
  it('escapes a name', () => {
    const d = dom(`<select>${staffOptions([{ id: 'a', name: '<b>x</b>' }])}</select>`);
    expect(d.querySelector('b')).toBeNull();
  });
});

describe('ratePct', () => {
  it('never disagrees with the domain wording of the completion rate', () => {
    for (const [due, ok] of [
      [4, 3],
      [14, 11],
      [3, 1],
      [7, 7],
      [1, 0],
      [9, 4],
      [31, 25],
    ]) {
      const row = { rateDue: due, rateOnTime: ok };
      expect(`${ratePct(row)}% (${ok} of ${due} on time)`).toBe(rateText(row));
    }
  });
  it('is null, not NaN or 0, when nothing was due', () => expect(ratePct({ rateDue: 0, rateOnTime: 0 })).toBeNull());
});
