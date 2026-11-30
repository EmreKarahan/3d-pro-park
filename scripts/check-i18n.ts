/**
 * Hardcoded-UI-text check (`npm run check:i18n`).
 *
 * Fails when a source file outside `src/i18n/locales` still contains:
 *   - a string literal with Turkish characters, or
 *   - literal text assigned to a visible slot (textContent / aria-label / …).
 *
 * Content names (level titles, car names) that are being migrated in the next
 * commit are reported separately and do not fail the run yet — see
 * `src/i18n/contentMigration.ts`.
 *
 * Run with Node's built-in TypeScript support:
 *   node scripts/check-i18n.ts
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  isExcludedFile,
  scanSource,
  type HardcodedTextViolation,
} from '../src/i18n/scanHardcodedText.ts';
import { isPendingContentFile } from '../src/i18n/contentMigration.ts';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1').replace(/[\\/]$/, '');
const SRC = join(ROOT, 'src');

function walk(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, files);
    else files.push(full);
  }
  return files;
}

const blocking: HardcodedTextViolation[] = [];
const pending: HardcodedTextViolation[] = [];

for (const file of walk(SRC)) {
  if (isExcludedFile(file)) continue;
  const relativePath = relative(ROOT, file).replace(/\\/g, '/');
  const found = scanSource(relativePath, readFileSync(file, 'utf8'));
  for (const violation of found) {
    (isPendingContentFile(relativePath) ? pending : blocking).push(violation);
  }
}

// index.html is static markup: check the Turkish-letter rule directly.
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
html.split(/\r?\n/).forEach((line, index) => {
  if (!/[çğıöşüÇĞİÖŞÜ]/.test(line)) return;
  blocking.push({
    file: 'index.html',
    line: index + 1,
    kind: 'turkish-literal',
    snippet: line.trim().slice(0, 60),
  });
});

if (pending.length > 0) {
  console.log(
    `i18n check: ${pending.length} string(s) still in content files (migrated in the next commit):`,
  );
  for (const violation of pending.slice(0, 5)) {
    console.log(`  ~ ${violation.file}:${violation.line} "${violation.snippet}"`);
  }
  if (pending.length > 5) console.log(`  ~ …and ${pending.length - 5} more`);
}

if (blocking.length === 0) {
  console.log('i18n check: OK — no hardcoded user-facing text');
  process.exit(0);
}

console.error(`i18n check: ${blocking.length} hardcoded text violation(s)`);
for (const violation of blocking) {
  console.error(`  ${violation.file}:${violation.line} [${violation.kind}] "${violation.snippet}"`);
}
process.exit(1);
