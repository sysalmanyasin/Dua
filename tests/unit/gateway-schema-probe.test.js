// The schema probe (candela-gateway/probe/): hash-locked, read-only, metadata only, and never part of the hourly snapshot.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkReadOnly } from '../../candela-gateway/tools/sql-guard.mjs';
import { hashSql } from '../../candela-gateway/tools/check-gateway-queries.mjs';

const root = new URL('../../candela-gateway/', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');
const probe = JSON.parse(read('probe/probe.json'));
const sql = read(probe.file);

describe('schema probe', () => {
  it('matches its recorded hash and passes the read-only guard', () => {
    expect(hashSql(sql)).toBe(probe.sha256);
    expect(checkReadOnly(sql)).toEqual([]);
  });

  it('reads INFORMATION_SCHEMA only, never a business table', () => {
    const code = sql.replace(/--[^\n]*/g, '');
    const sources = [...code.matchAll(/\b(?:FROM|JOIN)\s+([\w.]+)/gi)].map((m) => m[1]);
    expect(sources).toEqual(['INFORMATION_SCHEMA.COLUMNS']);
  });

  it('has a 60 second limit and one listed column per selected column', () => {
    expect(probe.timeoutSec).toBeLessThanOrEqual(60);
    expect([...sql.matchAll(/\bAS\s+(\w+)/g)].map((m) => m[1])).toEqual(probe.columns.map((c) => c.sql));
  });

  it('is not in the hourly query list', () => {
    expect(JSON.parse(read('queries.json')).queries.map((q) => q.id)).not.toContain(probe.id);
  });
});
