/**
 * Hardcoded-UI-text check (`npm run check:i18n`).
 *
 * Fails when a source file outside `src/i18n/locales` still contains:
 *   - a string literal with Turkish characters, or
 *   - literal text assigned to a visible slot (textContent / aria-label / …).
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

const ROOT = new URL('..', import.meta.url).pathname
  .replace(/^\/([A-Za-z]:)/, '$1')
  .replace(/[\\/]$/, '');
const SRC = join(ROOT, 'src');

function walk(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, files);
    else files.push(full);
  }
  return files;
}

const violations: HardcodedTextViolation[] = [];
for (const file of walk(SRC)) {
  if (isExcludedFile(file)) continue;
  const relativePath = relative(ROOT, file).replace(/\\/g, '/');
  violations.push(...scanSource(relativePath, readFileSync(file, 'utf8')));
}

// index.html is static markup: check the Turkish-letter rule directly.
readFileSync(join(ROOT, 'index.html'), 'utf8')
  .split(/\r?\n/)
  .forEach((line, index) => {
    if (!/[çğıöşüÇĞİÖŞÜ]/.test(line)) return;
    violations.push({
      file: 'index.html',
      line: index + 1,
      kind: 'turkish-literal',
      snippet: line.trim().slice(0, 60),
    });
  });

if (violations.length === 0) {
  console.log('i18n check: OK — no hardcoded user-facing text');
  process.exit(0);
}

console.error(`i18n check: ${violations.length} hardcoded text violation(s)`);
for (const violation of violations) {
  console.error(`  ${violation.file}:${violation.line} [${violation.kind}] "${violation.snippet}"`);
}
process.exit(1);
