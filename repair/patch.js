import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const hash = text => createHash('sha256').update(text).digest('hex');

// Fixed SHA-256 of LF-normalized ENV-001 content from ec24589ecfb28c907af1c104faf8517acbda1f17.
const baselineHashes = Object.freeze({
  'scenario.js': '1a0112b8a2ad17fb59d062293dc0a526f1602bebafa75ad7d1d90dda9d92748b',
  'evidence.json': 'd4c6e36a39ba1b4200f67c441a586db9c74690ca77cd95b29e6713c396a3b84c',
});

export function verifyBaseline(file, input) {
  const text = input.replaceAll('\r\n', '\n');
  if (hash(text) !== baselineHashes[file]) throw new Error('Baseline changed');
  return text;
}

export function pinned(file) {
  const path = new URL(`../experiments/env-001/${file}`, import.meta.url);
  return verifyBaseline(file, readFileSync(path, 'utf8'));
}

const source = pinned('scenario.js');
const start = source.indexOf('  A() {\n') + '  A() {\n'.length;
const end = source.indexOf('  },\n  B()');
export const original = source.slice(start, end);
const setting = 'process.env.PROOFSHIFT_MAX_WORKERS';

// A patch is ONLY the replacement body of A. No paths, agent-selected commands,
// extra statements, calculated identifiers, changed assertions or unparsed suffixes.
export function validatePatch(raw) {
  if (typeof raw !== 'string' || raw.length > 1400 || /[^\x20-\x7e\t\r\n]/.test(raw)) return null;
  const lines = raw.replaceAll('\r\n', '\n').trim().split('\n').map(line => line.trim());
  const name = /^const (previous|saved|prior) = process\.env\.PROOFSHIFT_MAX_WORKERS;$/.exec(lines[0])?.[1];
  if (!name || lines.length !== 8) return null;
  const allowed = [
    `const ${name} = ${setting};`, 'try {', `${setting} = '3';`,
    'assert.strictEqual(workerLimit(), 3);', '} finally {',
    `if (${name} === undefined) delete ${setting};`, `else ${setting} = ${name};`, '}',
  ];
  if (!lines.every((line, i) => line === allowed[i])) return null;
  const body = lines.map((line, i) => ([2, 3, 5, 6].includes(i) ? '      ' : '    ') + line + '\n').join('');
  const candidate = source.slice(0, start) + body + source.slice(end);
  return { body, candidate, sha256: hash(candidate) };
}

// Use the actual patched methods, binding their two imports to the Phase 2 observers.
export function instrument(raw) {
  const patch = validatePatch(raw);
  if (!patch) throw new Error('Unsupported candidate');
  const methods = patch.candidate.slice(source.indexOf('const tests ='), patch.candidate.indexOf('const state ='));
  return `function bind({read: workerLimit, strictEqual}) {
    const assert = {strictEqual};
    ${methods}
    return tests;
  }
  export const fixtures = { candidate: {
    A(context) { bind(context).A(); }, B(context) { bind(context).B(); }
  } };`;
}
