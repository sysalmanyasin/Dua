/* global console, process, URL */
// Checks the approved query library: registry shape, files exist, each file is read-only, and each file matches its recorded sha256.
// `node candela-gateway/tools/check-gateway-queries.mjs --write-hashes` updates the hashes after a REVIEWED change to a .sql file.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { checkReadOnly } from './sql-guard.mjs';

const root = new URL('../', import.meta.url);
const regUrl = new URL('queries.json', root);
export const hashSql = (text) => createHash('sha256').update(text.replace(/\r\n/g, '\n'), 'utf8').digest('hex');

export function checkRegistry(registry, read = (rel) => readFileSync(new URL(rel, root), 'utf8')) {
  const problems = [];
  const ids = new Set();
  const keys = new Set();
  for (const q of registry.queries) {
    if (ids.has(q.id)) problems.push(`${q.id}: duplicate id`);
    ids.add(q.id);
    if (keys.has(q.jsonKey)) problems.push(`${q.id}: duplicate jsonKey ${q.jsonKey}`);
    keys.add(q.jsonKey);
    if (!(q.rowCap > 0) || !(q.timeoutSec > 0) || !(q.timeoutSec <= 60))
      problems.push(`${q.id}: rowCap/timeoutSec invalid (timeout must be 1 to 60)`);
    const sqlNames = q.columns.map((c) => c.sql.toLowerCase());
    if (new Set(sqlNames).size !== sqlNames.length) problems.push(`${q.id}: duplicate sql column`);
    const jsonNames = q.columns.map((c) => c.json);
    if (new Set(jsonNames).size !== jsonNames.length) problems.push(`${q.id}: duplicate json key`);
    for (const c of q.columns)
      if (!['string', 'int', 'double', 'double_or_null', 'date', 'bool'].includes(c.type))
        problems.push(`${q.id}.${c.sql}: unknown type ${c.type}`);
    let text;
    try {
      text = read(q.file);
    } catch {
      problems.push(`${q.id}: file ${q.file} missing`);
      continue;
    }
    for (const p of checkReadOnly(text)) problems.push(`${q.id}: ${p}`);
    if (hashSql(text) !== q.sha256) problems.push(`${q.id}: sha256 does not match ${q.file} (reviewed change? run --write-hashes)`);
  }
  for (const t of registry.tablesUsed) if (!/^[A-Za-z0-9_]+$/.test(t)) problems.push(`table name not plain: ${t}`);
  return problems;
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file://').href) {
  const registry = JSON.parse(readFileSync(regUrl, 'utf8'));
  if (process.argv.includes('--write-hashes')) {
    for (const q of registry.queries) q.sha256 = hashSql(readFileSync(new URL(q.file, root), 'utf8'));
    writeFileSync(regUrl, JSON.stringify(registry, null, 2) + '\n');
    console.log('hashes written');
  }
  const problems = checkRegistry(registry);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log(`ok: ${registry.queries.length} queries`);
}
