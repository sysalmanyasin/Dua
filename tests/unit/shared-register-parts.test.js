import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Shared register parts every module may use (docs/modules/DESIGN_SYSTEM.md): the ledger total, the status word and the info note.
const shared = readFileSync('css/components.css', 'utf8');
const inventory = readFileSync('css/inventory.css', 'utf8');
const rule = (css, selector) => css.match(new RegExp(`${selector.replace(/[.[\]()]/g, '\\$&')} \\{([^}]*)\\}`))?.[1] ?? '';

describe('shared ledger total', () => {
  it('is ruled with a hairline above and a double rule below', () => {
    const body = rule(shared, '.ledger-total');
    expect(body).toMatch(/border-top:\s*1px solid var\(--control-border\)/);
    expect(body).toMatch(/border-bottom:\s*4px double var\(--control-border\)/);
    expect(body).toMatch(/font-family:\s*var\(--mono\)/);
    expect(body).toMatch(/font-variant-numeric:\s*tabular-nums/);
  });
  it('turns red for a loss and has a quiet label', () => {
    expect(rule(shared, '.ledger-total.neg')).toMatch(/color:\s*var\(--danger\)/);
    expect(rule(shared, '.ledger-total-label')).toMatch(/color:\s*var\(--text-muted\)/);
  });
});

describe('shared status word', () => {
  it('is a thin-boxed word, not a pill', () => {
    const body = rule(shared, '.status-word');
    expect(body).toMatch(/border:\s*1px solid var\(--border\)/);
    expect(body).toMatch(/border-radius:\s*var\(--r-1\)/);
  });
  it('colours each state by what it means', () => {
    expect(rule(shared, '.status-word.is-open')).toMatch(/color:\s*var\(--primary\)/);
    expect(rule(shared, '.status-word.is-ok')).toMatch(/color:\s*var\(--ok\)/);
    expect(rule(shared, '.status-word.is-attention')).toMatch(/color:\s*var\(--attention-text\)[^}]*border-color:\s*var\(--attention\)/);
    expect(rule(shared, '.status-word.is-bad')).toMatch(/color:\s*var\(--danger\)/);
  });
});

describe('shared info note', () => {
  it('lives in components.css, so Emergency Billing does not depend on the Inventory stylesheet', () => {
    expect(rule(shared, '.note-info')).toMatch(/background:\s*var\(--surface-2\)/);
    expect(inventory).not.toMatch(/\.note-info/);
  });
  it('keeps the box it always had', () => {
    const body = rule(shared, '.note-info');
    expect(body).toMatch(/border:\s*1px solid var\(--border\)/);
    expect(body).toMatch(/border-radius:\s*var\(--radius\)/);
    expect(body).toMatch(/padding:\s*var\(--space-2\) var\(--space-3\)/);
  });
});

describe('shared parts use tokens only', () => {
  it('has no colour literal in the new rules', () => {
    const from = shared.indexOf('/* ── register parts');
    expect(from).toBeGreaterThan(0);
    expect(shared.slice(from).match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []).toEqual([]);
  });
});
