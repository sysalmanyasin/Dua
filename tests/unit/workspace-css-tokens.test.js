import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('css/workspace.css', 'utf8');
const redesigned = css.slice(css.indexOf('Sheet, full screen'));

describe('workspace redesign styles', () => {
  it('takes colours from the shared tokens', () => {
    expect(redesigned).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });
  it('no longer reads the retired amber alias', () => {
    expect(css).not.toContain('var(--amber)');
  });
});
