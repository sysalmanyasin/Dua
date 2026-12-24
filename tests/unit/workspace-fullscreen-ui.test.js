import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import manifest from '../../js/modules/workspace/manifest.js';

const css = readFileSync('css/shell.css', 'utf8');

describe('a sheet is full screen', () => {
  it('only the sheet route asks for the whole page', () => {
    expect(manifest.routes.filter((r) => r.fullScreen).map((r) => r.path)).toEqual(['/workspace/sheet']);
  });
  it('the shell hides its menus but not the attendance warning', () => {
    for (const part of ['app-header', 'app-sidebar', 'nl-bar']) expect(css).toContain(`.app-shell.full-page .${part}`);
    expect(css).not.toContain('.full-page .tracking-banner');
  });
});
