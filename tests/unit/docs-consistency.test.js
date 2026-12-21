// Docs-consistency guard (Audit 0, T6). docs/PROJECT_STATUS.md carries a small block of structural facts between
// <!-- repo-facts --> markers. This test fails when they drift from the repository, so the status document cannot silently go stale
// the way the 22 Nov snapshot did (92 vs 131 migrations). Update the block when you add a migration, test file, function or module.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const count = (dir, re) => readdirSync(path.join(root, dir)).filter((f) => re.test(f)).length;

const status = read('docs/PROJECT_STATUS.md');
const block = /<!-- repo-facts -->([\s\S]*?)<!-- \/repo-facts -->/.exec(status)?.[1] ?? '';
const fact = (key) => Number(new RegExp(`^- ${key}: (\\d+)\\s*$`, 'm').exec(block)?.[1]);

describe('docs/PROJECT_STATUS.md repo-facts block', () => {
  it('exists and lists the four structural facts', () => {
    for (const k of ['Migration files', 'Database test files', 'Registered modules', 'Edge Functions'])
      expect(fact(k), k).toBeGreaterThan(0);
  });
  it('matches the number of migration files', () => expect(fact('Migration files')).toBe(count('supabase/migrations', /^\d{4}_.*\.sql$/)));
  it('matches the number of database test files', () => expect(fact('Database test files')).toBe(count('supabase/tests', /_test\.sql$/)));
  it('matches the number of registered modules', async () => {
    const { MODULE_IDS } = await import('../../js/modules/index.js');
    expect(fact('Registered modules')).toBe(MODULE_IDS.length);
  });
  it('matches the number of Edge Functions', () => {
    const dirs = readdirSync(path.join(root, 'supabase/functions'), { withFileTypes: true }).filter(
      (d) => d.isDirectory() && !d.name.startsWith('_') && d.name !== 'node_modules',
    );
    expect(fact('Edge Functions')).toBe(dirs.length);
  });
});

describe('workflow and docs agree on the Edge Functions', () => {
  it('CI type-checks every Edge Function directory', () => {
    const ci = read('.github/workflows/ci.yml');
    const listed = /for f in ([^;]+); do/.exec(ci)?.[1].trim().split(/\s+/) ?? [];
    const dirs = readdirSync(path.join(root, 'supabase/functions'), { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('_') && d.name !== 'node_modules')
      .map((d) => d.name);
    expect(listed.sort()).toEqual(dirs.sort());
  });
  it('every function with a public (verify_jwt = false) entry has its own check documented in config.toml', () => {
    const toml = read('supabase/config.toml');
    const pub = [...toml.matchAll(/\[functions\.([\w-]+)\]\s*\nverify_jwt = false/g)].map((m) => m[1]);
    for (const name of pub) expect(readdirSync(path.join(root, 'supabase/functions')), name).toContain(name);
  });
});

describe('every non-historical doc that names a count agrees with the repository', () => {
  it('README and the status document do not state a stale migration-file count', () => {
    const n = count('supabase/migrations', /^\d{4}_.*\.sql$/);
    for (const f of ['README.md', 'docs/PROJECT_STATUS.md']) {
      for (const m of read(f).matchAll(/(\d+) migration (?:SQL )?files/gi)) expect(Number(m[1]), `${f}: "${m[0]}"`).toBe(n);
    }
  });
});

// ---- Added by the 11 Dec 2026 documentation reconciliation. Everything below derives its expected values from the repository.
const walk = (dir, re, out = []) => {
  for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) {
      if (e.name !== 'node_modules') walk(rel, re, out);
    } else if (re.test(e.name)) out.push(rel);
  }
  return out;
};
const edgeDirs = () =>
  readdirSync(path.join(root, 'supabase/functions'), { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_') && d.name !== 'node_modules')
    .map((d) => d.name);

// The documents a new reader trusts as current. History and dated records are deliberately not in this list.
const CURRENT_DOCS = [
  'README.md',
  'docs/README.md',
  'docs/PROJECT_STATUS.md',
  'docs/PERMISSIONS.md',
  'docs/MODULE_FACTS.md',
  'docs/DEVICE_ACCEPTANCE_CHECKLIST.md',
  'docs/ARCHITECTURE.md',
  'docs/MODULES.md',
  'docs/DATABASE_DESIGN.md',
  'docs/SECURITY_MODEL.md',
  'docs/SETUP.md',
  'docs/TESTING.md',
  'docs/TEST_ACCEPTANCE_MATRIX.md',
  'docs/RUNBOOK.md',
  'docs/USER_GUIDE.md',
  'docs/ADMIN_GUIDE.md',
  'docs/ROADMAP.md',
  'docs/KNOWN_ISSUES.md',
  'docs/CHANGELOG.md',
  'docs/ANDROID_ARCHITECTURE.md',
  'docs/BUSINESS_RULES.md',
  'candela-gateway/README.md',
];

describe('more repo-facts, all derived from source', () => {
  // The unit test file count is deliberately not listed: every PR that adds a test changed that one line, so any two open PRs conflicted on it.
  it('lists workflows', () => {
    expect(fact('GitHub workflows')).toBe(count('.github/workflows', /\.ya?ml$/));
  });
  it('every folder under js/modules that has a manifest is registered, and nothing else is', async () => {
    const { MODULE_IDS } = await import('../../js/modules/index.js');
    const dirs = readdirSync(path.join(root, 'js/modules'), { withFileTypes: true })
      .filter((d) => d.isDirectory() && walk(`js/modules/${d.name}`, /^manifest\.js$/).length > 0)
      .map((d) => d.name);
    expect([...MODULE_IDS].sort()).toEqual(dirs.sort());
  });
  it('migration versions are unique four-digit numbers with a name', () => {
    const files = readdirSync(path.join(root, 'supabase/migrations'));
    const versions = files.map((f) => /^(\d{4})_[a-z0-9_]+\.sql$/.exec(f)?.[1]);
    expect(files.filter((_, i) => !versions[i])).toEqual([]);
    expect(new Set(versions).size).toBe(versions.length);
  });
  it('every Edge Function folder has an index.ts and a handler test', () => {
    const tests = readdirSync(path.join(root, 'tests/unit'))
      .filter((f) => f.startsWith('edge-'))
      .join(' ');
    const covered = {
      'widget-today': 'device-endpoints',
      'widget-summary': 'device-endpoints',
      'attendance-event': 'device-endpoints',
      'notify-push': 'device-endpoints',
    };
    for (const name of edgeDirs()) {
      expect(readdirSync(path.join(root, 'supabase/functions', name)), name).toContain('index.ts');
      expect(tests, name).toContain(covered[name] ?? name.replace('sync-inventory-from-dropbox', 'sync-inventory'));
    }
  });
});

describe('current documentation is internally valid', () => {
  it('all required current documents exist', () => {
    for (const f of CURRENT_DOCS) expect(() => read(f), f).not.toThrow();
  });
  it('relative Markdown links resolve', () => {
    const bad = [];
    for (const f of CURRENT_DOCS) {
      for (const m of read(f).matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
        const t = m[1];
        if (/^(https?:|mailto:)/.test(t)) continue;
        try {
          readFileSync(path.join(root, path.dirname(f), t));
        } catch (e) {
          if (e.code === 'EISDIR') continue;
          bad.push(`${f} -> ${t}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
  it('backticked source paths exist (old-repository references in MODULES.md section 9.1 are exempt)', () => {
    const bad = [];
    const re =
      /`((?:docs|js|supabase|tests|tools|candela-gateway|android-app|android-mailroutine|inventory-lookup|css|\.github)\/[A-Za-z0-9_./-]+\.[A-Za-z0-9]+)`/g;
    for (const f of CURRENT_DOCS) {
      let text = read(f);
      if (f === 'docs/MODULES.md') text = text.replace(/### 9\.1 Where the old rules live[\s\S]*?(?=\n##? )/, '');
      for (const m of text.matchAll(re)) {
        const rel = m[1];
        if (/[*<>]/.test(rel)) continue;
        const candidates = [rel, f.startsWith('candela-gateway/') ? `candela-gateway/${rel}` : null].filter(Boolean);
        if (
          !candidates.some((c) => {
            try {
              readFileSync(path.join(root, c));
              return true;
            } catch {
              return false;
            }
          })
        )
          bad.push(`${f}: ${rel}`);
      }
    }
    // A file that is only named as a future or generated output is listed here with the reason; keep this list empty if you can.
    expect(bad).toEqual([]);
  });
  it('every workflow and every application folder is named in the README or ARCHITECTURE', () => {
    const text = read('README.md') + read('docs/ARCHITECTURE.md') + read('docs/TESTING.md');
    for (const w of walk('.github/workflows', /\.ya?ml$/)) expect(text, w).toContain(path.basename(w));
    for (const a of ['android-app', 'android-mailroutine', 'inventory-lookup', 'candela-gateway'])
      expect(read('README.md'), a).toContain(a);
  });
  it('current documents state no Edge Function count other than the folder count or the deployed count (one fewer)', () => {
    const n = edgeDirs().length;
    const bad = [];
    for (const f of ['README.md', 'docs/SETUP.md', 'docs/ARCHITECTURE.md', 'docs/TESTING.md', 'docs/KNOWN_ISSUES.md']) {
      for (const m of read(f).matchAll(/\b(\d+) Edge Function(?:s| folders?)|Edge Functions \((\d+) folders/gi)) {
        if (![n, n - 1].includes(Number(m[1] ?? m[2]))) bad.push(`${f}: ${m[0]}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('the status document keeps its evidence structure and a dated audit snapshot', () => {
    const top = status.split('## Earlier snapshots')[0];
    expect(top).toMatch(/\*\*Audit snapshot:\*\* \d{1,2} [A-Z][a-z]{2} 2026/);
    for (const h of ['### Evidence ladder', '### Production state in one table', '### Documentation audit status'])
      expect(top, h).toContain(h);
    expect(top).toMatch(/live read/i);
  });
});

describe('docs/PERMISSIONS.md matches the source', () => {
  const doc = read('docs/PERMISSIONS.md');
  const documented = [...doc.matchAll(/^\| `([a-z_]+\.[a-z_]+)` \|/gm)].map((m) => m[1]);
  const migrations = walk('supabase/migrations', /\.sql$/)
    .map((f) => read(f))
    .join('\n');
  const jsFiles = walk('js', /\.js$/);
  it('lists each key once and the count in its intro is the number of rows', () => {
    expect(new Set(documented).size).toBe(documented.length);
    expect(Number(/the (\d+) permission keys/.exec(doc)?.[1])).toBe(documented.length);
  });
  it('every documented key exists in the migrations', () => {
    for (const k of documented) expect(migrations, k).toContain(`'${k}'`);
  });
  it('every key used by a manifest or a can()/hasPerm() call in js/ is documented', () => {
    const used = new Set();
    for (const f of jsFiles) {
      const t = read(f);
      for (const m of t.matchAll(/(?:permission:|can\(|hasPerm\(|requirePerm\()\s*'([a-z_]+\.[a-z_]+)'/g)) used.add(m[1]);
    }
    expect([...used].filter((k) => !documented.includes(k))).toEqual([]);
  });
  it('every has_perm() literal in the migrations is documented', () => {
    const used = new Set([...migrations.matchAll(/has_perm\(\s*'([a-z_]+\.[a-z_]+)'/g)].map((m) => m[1]));
    expect([...used].filter((k) => !documented.includes(k))).toEqual([]);
  });
});

describe('docs/MODULE_FACTS.md is generated from the source', () => {
  it('equals the output of tools/gen-module-facts.mjs (run `node tools/gen-module-facts.mjs` to refresh it)', async () => {
    const { buildModuleFacts } = await import('../../tools/gen-module-facts.mjs');
    const generated = await buildModuleFacts();
    expect(read('docs/MODULE_FACTS.md')).toBe(generated);
  });
  it('every lazy-loaded file named by a manifest exists', () => {
    expect(read('docs/MODULE_FACTS.md')).not.toContain('MISSING');
  });
});

describe('config.toml and the functions agree', () => {
  it('every [functions.x] entry in config.toml is a real function folder with verify_jwt = false', () => {
    const toml = read('supabase/config.toml');
    const names = [...toml.matchAll(/\[functions\.([\w-]+)\]\s*\nverify_jwt = (\w+)/g)];
    const dirs = edgeDirs();
    for (const [, name, v] of names) {
      expect(dirs, name).toContain(name);
      expect(v, name).toBe('false');
    }
  });
  it('the lockout numbers stated in SECURITY_MODEL match the code', () => {
    const v = read('supabase/functions/_shared/validate.ts');
    const user = /MAX_FAILS_PER_USER = (\d+)/.exec(v)[1];
    const ip = /MAX_FAILS_PER_IP = (\d+)/.exec(v)[1];
    const win = /LOCK_WINDOW_MIN = (\d+)/.exec(v)[1];
    const doc = read('docs/SECURITY_MODEL.md');
    expect(doc).toContain(`${user} failed attempts per username and ${ip} per address`);
    expect(doc).toContain(`within ${win} minutes`);
  });
});

describe('module documents name only test files that exist', () => {
  it('every `tests/...` path in docs/modules/<module>.md exists (progress and session notes are history and are not checked)', () => {
    const docs = readdirSync(path.join(root, 'docs/modules')).filter(
      (f) => f.endsWith('.md') && !/\.(progress|next-session|session-prompt|audit-[^.]*|acceptance)\.md$/.test(f),
    );
    const bad = [];
    for (const f of docs) {
      for (const m of read(`docs/modules/${f}`).matchAll(/`(tests\/[A-Za-z0-9_./-]+\.[a-z]+)`/g)) {
        try {
          readFileSync(path.join(root, m[1]));
        } catch {
          bad.push(`${f}: ${m[1]}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});

describe('the device acceptance checklist names real routes and stays blank', () => {
  const doc = read('docs/DEVICE_ACCEPTANCE_CHECKLIST.md');
  it('every `/route` in it exists in a module manifest', () => {
    const manifests = walk('js/modules', /^manifest\.js$/)
      .map((f) => read(f))
      .join('\n');
    const have = new Set([...manifests.matchAll(/path: '(\/[^']*)'/g)].map((m) => m[1]));
    const used = [...doc.matchAll(/`(\/[a-z][a-z0-9/_-]*)`/g)].map((m) => m[1]);
    expect(used.filter((r) => !have.has(r))).toEqual([]);
  });
  it('has no recorded result: every step row has an empty P/F/N cell', () => {
    const rows = doc.split('\n').filter((l) => /^\| \d+\.\d+ \|/.test(l));
    expect(rows.length).toBeGreaterThan(40);
    for (const r of rows) expect(r.split('|')[4].trim(), r).toBe('');
  });
});
