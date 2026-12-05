import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Printed Manager paper (payslips, reports) is customer- and staff-facing and is frozen: the screen redesign must not change it.
// tests/fixtures/manager-print-blocks.css is a copy of every @media print block of css/manager.css taken before the redesign.
function printBlocks(css) {
  const out = [];
  let from = 0;
  for (;;) {
    const start = css.indexOf('@media print', from);
    if (start < 0) return out;
    let depth = 0;
    let i = css.indexOf('{', start);
    do {
      depth += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0;
      i += 1;
    } while (depth > 0);
    out.push(css.slice(start, i));
    from = i;
  }
}

describe('Manager print rules are frozen', () => {
  it('keeps every @media print block of css/manager.css exactly as it was', () => {
    const now = printBlocks(readFileSync('css/manager.css', 'utf8')).join('\n\n') + '\n';
    expect(now).toBe(readFileSync('tests/fixtures/manager-print-blocks.css', 'utf8'));
  });
  it('still has the two blocks', () => {
    expect(printBlocks(readFileSync('css/manager.css', 'utf8'))).toHaveLength(2);
  });
});
