// Sets the app version in every place that must agree, so a release never fails on "versions disagree".
//   node scripts/bump-version.mjs 1.0.1
// Changes: src-tauri/tauri.conf.json, package.json, package-lock.json (root entries), src-tauri/Cargo.toml and the dua-windows
// entry in src-tauri/Cargo.lock (`cargo test --locked` in the release workflow refuses a lock file that is behind). Then run
// `node scripts/check-shell.mjs`, commit, open a pull request, merge, and push the tag win-v<version>.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const shell = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) {
  console.error('Usage: node scripts/bump-version.mjs 1.2.3');
  process.exit(1);
}

const edit = (file, fn) => {
  const path = join(shell, file);
  const before = readFileSync(path, 'utf8');
  const after = fn(before);
  if (after === before) console.log(`${file}: already ${version}`);
  else console.log(`${file}: updated`);
  writeFileSync(path, after);
};

// JSON files: replace only the first "version" of the top level (and the root package entry of the lock file), keep formatting.
const setFirstVersion = (text) => text.replace(/("version":\s*")[^"]+(")/, `$1${version}$2`);
edit('src-tauri/tauri.conf.json', setFirstVersion);
edit('package.json', setFirstVersion);
edit('package-lock.json', (text) => {
  const json = JSON.parse(text);
  json.version = version;
  if (json.packages?.['']) json.packages[''].version = version;
  return JSON.stringify(json, null, 2) + '\n';
});
edit('src-tauri/Cargo.toml', (text) => text.replace(/^version = "[^"]+"/m, `version = "${version}"`));
edit('src-tauri/Cargo.lock', (text) => text.replace(/(name = "dua-windows"\nversion = ")[^"]+(")/, `$1${version}$2`));
console.log(`\nVersion is now ${version}. Next: node scripts/check-shell.mjs`);
