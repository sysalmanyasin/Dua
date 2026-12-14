// sw.js is built, not committed (see tools/sw-precache.mjs). Build it once before the unit tests so they read the current file list.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rewrite } from '../../tools/sw-precache.mjs';

export default function setup() {
  const root = resolve(import.meta.dirname, '../..');
  writeFileSync(resolve(root, 'sw.js'), rewrite(readFileSync(resolve(root, 'sw.template.js'), 'utf8'), root).text);
}
