// On-demand report library (candela-gateway/reports.json): hash-locked, read-only, parameters bound, never part of the hourly snapshot.
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { checkReadOnly } from '../../candela-gateway/tools/sql-guard.mjs';
import { hashSql } from '../../candela-gateway/tools/check-gateway-queries.mjs';

const root = new URL('../../candela-gateway/', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');
const { reports } = JSON.parse(read('reports.json'));

describe.each(reports)('report $id', (r) => {
  const sql = read(r.file);
  const code = sql.replace(/--[^\n]*/g, '');

  it('is hash-locked and read-only', () => {
    expect(hashSql(sql)).toBe(r.sha256);
    expect(checkReadOnly(sql)).toEqual([]);
  });

  it('uses exactly its declared parameters and declares no variables itself', () => {
    const used = new Set([...code.matchAll(/@(\w+)/g)].map((m) => m[1].toLowerCase()));
    expect([...used].sort()).toEqual(Object.keys(r.params).sort());
    expect(code).not.toMatch(/\bDECLARE\b/i);
  });

  it('is limited to shop 10, has caps, and needs a restricted permission', () => {
    expect(code).toMatch(/shop_id = 10/i);
    expect(r.rowCap).toBeLessThanOrEqual(5000);
    expect(r.timeoutSec).toBeLessThanOrEqual(60);
    expect(r.permission).toBe('candela.view');
  });
});

it('no report is in the hourly query list', () => {
  const hourly = JSON.parse(read('queries.json')).queries.map((q) => q.id);
  for (const r of reports) expect(hourly).not.toContain(r.id);
});

it('the database allow-list matches reports.json', () => {
  const dir = new URL('../../supabase/migrations/', import.meta.url);
  const sql = readdirSync(dir)
    .filter((f) => /^15\d\d_gw_reports.*\.sql$/.test(f))
    .map((f) => readFileSync(new URL(f, dir), 'utf8'))
    .join('\n');
  const rows = [...sql.matchAll(/\('(\w+)', '[^']+', '([\w.]+)',\s*'(\{.*\})', (\d+|null), (\d+), (\d+), (\w+)\)/g)];
  expect(rows.map((m) => m[1]).sort()).toEqual(reports.map((r) => r.id).sort());
  for (const [, id, permission, params, maxDays, rowCap, version, enabled] of rows) {
    const r = reports.find((x) => x.id === id);
    expect({
      permission,
      params: JSON.parse(params),
      maxDays: maxDays === 'null' ? undefined : +maxDays,
      rowCap: +rowCap,
      schemaVersion: +version,
    }).toEqual({
      permission: r.permission,
      params: r.params,
      maxDays: r.maxDays,
      rowCap: r.rowCap,
      schemaVersion: r.schemaVersion,
    });
    expect(enabled).toBe('false');
  }
});

describe('the live stock update ("Sync now")', () => {
  const poller = read('Invoke-GatewayPoller.ps1');
  const migration = readFileSync(new URL('../../supabase/migrations/1507_gw_stock_refresh.sql', import.meta.url), 'utf8');

  it('is a registered type that arrives switched off, needs inventory.sync and runs no SQL of its own', () => {
    expect(migration).toMatch(/\('stock_refresh', '[^']+', 'inventory\.sync', '\{\}', null, 1, 1, false\)/);
    expect(reports.map((r) => r.id)).not.toContain('stock_refresh');
  });

  it('the poller answers it by running the hourly cycle script, after the hourly read has finished, and never longer than the 90 s lease', () => {
    expect(poller).toMatch(/query_id -eq 'stock_refresh'/);
    expect(poller).toMatch(/Wait-GwQuiet 20/);
    expect(poller).toMatch(/Invoke-GatewayCycle\.ps1/);
    const wait = Number(poller.match(/WaitForExit\((\d+)\)/)?.[1]);
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThan(90_000);
  });

  it('only short messages of its own leave the shop computer, and it sends no rows besides the done marker', () => {
    expect(poller).toMatch(/\^\(BUSY\|FAILED\): \(\.\+\)\$/);
    expect(poller).toContain('"rows":[{"updated":true}]');
  });

  it('the cycle script it starts is the same one the hourly task runs', () => {
    expect(read('Install-GatewayTask.ps1')).toMatch(/Invoke-GatewayCycle\.ps1/);
  });
});

it('a report never takes the lock of the hourly upload', () => {
  for (const f of ['Invoke-GatewayPoller.ps1', 'Invoke-Report.ps1', 'ReportRunner.ps1']) {
    expect(read(f), f).not.toMatch(/New-Object System\.Threading\.Mutex\([^)]*CandelaGatewaySnapshot/);
  }
});
