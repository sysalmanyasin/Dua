// @vitest-environment jsdom
// The Owner guide had no test at all. It is static text, so these hold its shape: readable sections, real lists, the real status words.
import { beforeEach, describe, expect, it } from 'vitest';
import { STATUS } from '../../js/modules/tasks/domain/tasks.js';
import { mount } from '../../js/modules/tasks/ui/guide.js';

let el;
beforeEach(async () => {
  document.body.innerHTML = '<div id="root"></div>';
  el = document.getElementById('root');
  await mount(el);
});

describe('Owner guide', () => {
  it('is one Task page with a title', () => {
    expect(el.querySelector('h1').textContent).toBe('Owner guide');
    expect(el.querySelector('.tk-app.tk-guide')).not.toBeNull();
  });

  it('has nine sections with plain titles, the first one open', () => {
    const sections = [...el.querySelectorAll('details.tk-more')];
    expect(sections.map((d) => d.querySelector('summary').textContent.trim())).toEqual([
      'Who can do what',
      'The life of a task',
      'Creating and changing tasks (All Tasks)',
      'Checking work (To Verify)',
      'Change requests',
      'Schedules (tasks that repeat)',
      'Team page and overdue',
      'Who gets which message',
      'If something looks wrong',
    ]);
    expect(sections.map((d) => d.open)).toEqual([true, false, false, false, false, false, false, false, false]);
  });

  it('gives every section some text', () => {
    for (const d of el.querySelectorAll('details.tk-more'))
      expect(d.querySelector('.tk-prose').textContent.trim().length).toBeGreaterThan(40);
  });

  it('shows the life of a task with the real status words, so the guide and the lists use one vocabulary', () => {
    const life = el.querySelector('ol.tk-life');
    const words = [...life.querySelectorAll('.status-word')].map((w) => w.textContent);
    for (const s of Object.values(STATUS)) expect(words).toContain(s.label);
    expect(life.querySelector('.status-word.is-ok').textContent).toBe('Done');
    expect(life.querySelector('.status-word.is-bad').textContent).toBe('Needs correction');
  });

  it('keeps who is told what, with column headings', () => {
    const table = el.querySelector('table');
    expect([...table.querySelectorAll('th[scope="col"]')].map((h) => h.textContent)).toEqual(['What happens', 'Who is told']);
    expect(table.textContent).toContain('Work handed in');
    expect(table.textContent).toContain('The Owner only');
  });

  it('uses real lists, not a row of run-on paragraphs', () => {
    expect(el.querySelectorAll('.tk-prose ul.tk-list > li').length).toBeGreaterThan(10);
  });
});
