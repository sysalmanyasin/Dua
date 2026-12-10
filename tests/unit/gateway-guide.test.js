// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { GUIDE, guideMarkdown, stepCount } from '../../js/modules/candela-sales/domain/guide.js';

describe('Gateway guide data', () => {
  it('has both parts with numbered steps, 4A and 4B sharing a number', () => {
    expect(GUIDE.parts.map((p) => p.id)).toEqual(['back', 'return']);
    expect(GUIDE.parts[1].steps.map((s) => s.no)).toEqual(['1', '2', '3', '4A', '4B', '5', '6', '7', '8', '9', '10']);
    expect(stepCount()).toBe(20);
  });
  it('every step says who does it and every command is one line', () => {
    for (const p of GUIDE.parts)
      for (const s of p.steps) {
        expect(['you', 'claude', 'both']).toContain(s.who);
        for (const c of s.cmd ?? []) expect(c).not.toContain('\n');
      }
  });
  it('keeps the order that protects the stock: shadow before the Dropbox pull, the pull off before live', () => {
    const back = GUIDE.parts[0].steps.map((s) => s.title + ' ' + s.text);
    expect(back.findIndex((t) => /shadow/.test(t))).toBeLessThan(back.findIndex((t) => /switches the Dropbox pull back on/.test(t)));
    const text = JSON.stringify(GUIDE.parts[1]);
    expect(text.indexOf('switches the Dropbox pull OFF first')).toBeLessThan(text.indexOf('to live and Save'));
  });
  it('holds no secret: no tokens, keys or passwords, only the word password in the Windows box instruction', () => {
    const text = JSON.stringify(GUIDE);
    expect(text).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}|sb_secret|sbp_|ghp_|[0-9a-f]{64}/);
  });
  it('the Markdown copy in docs is up to date (run node tools/gateway-guide-md.mjs)', () => {
    expect(readFileSync('docs/modules/gateway-guide.md', 'utf8')).toBe(guideMarkdown());
  });
});

describe('Gateway guide page', () => {
  it('shows every step, prints on its own sheet and cleans up', async () => {
    document.body.innerHTML = '<div id="p"></div>';
    const el = document.getElementById('p');
    const { mount } = await import('../../js/modules/candela-sales/ui/guide.js');
    const leave = await mount(el);
    expect(el.querySelectorAll('.gg-step').length).toBe(stepCount());
    expect(el.textContent).toContain('Go back to Dropbox now');
    expect(el.textContent).toContain('Golden rule');
    const print = vi.fn(() => window.dispatchEvent(new Event('afterprint')));
    window.print = print;
    el.querySelector('[data-act="print"]').click();
    expect(print).toHaveBeenCalledTimes(1);
    expect(document.getElementById('print-root')).toBeNull();
    expect(document.body.classList.contains('printing-report')).toBe(false);
    leave();
  });
});
