import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The "You have 3 new messages" notice popped up over the header text on a wide screen (a fixed 76px from the top).
// It now sits under the sticky bars (--stick-top, published by the shell) and uses the tokens, inverse of the page like a toast.
const css = readFileSync('css/shell.css', 'utf8');
const rule = (selector) => {
  const m = css.match(new RegExp(`${selector.replace(/[#.]/g, '\\$&')}\\s*\\{([^}]*)\\}`));
  if (!m) throw new Error(`no rule for ${selector}`);
  return m[1];
};

describe('the new-message notice', () => {
  it('sits under the sticky bars', () => {
    expect(rule('#bell-notices')).toMatch(/top:\s*calc\(var\(--stick-top,\s*\d+px\)\s*\+\s*var\(--space-2\)\)/);
  });
  it('uses tokens, not colour literals', () => {
    const body = rule('.bell-notice');
    expect(body).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    expect(body).toMatch(/background:\s*var\(--text\)/);
    expect(body).toMatch(/color:\s*var\(--bg\)/);
    expect(body).toMatch(/border-radius:\s*var\(--r-2\)/);
    expect(body).toMatch(/box-shadow:\s*var\(--shadow\)/);
  });
});
