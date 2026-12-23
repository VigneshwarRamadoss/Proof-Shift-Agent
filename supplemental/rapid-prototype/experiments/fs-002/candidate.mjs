import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const hash = text => createHash('sha256').update(text).digest('hex');
// Historical fixture kept as immutable evidence, not the actively maintained manual comparator.
const source = readFileSync(new URL('../../input/fs-002-scenario-v1.txt', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
if (hash(source) !== '658677e5f55698fc07c22cf651bbfc621f8b69afdbd13fce709dd8ec25d6bea6') throw Error('Historical fixture changed');
const marker = 'function cleanup() {\n';
const start = source.indexOf(marker) + marker.length;
const end = source.indexOf('\n}\ntry {', start);
if (start < marker.length || end < start) throw Error('Fixture layout changed');

// Only the approved cleanup grammar is allowed; arbitrary model code never reaches a process.
function tokenize(raw) {
  if (typeof raw !== 'string' || raw.length > 2000 || /[^\x20-\x7e\t\r\n]/.test(raw)) return null;
  let body = raw.trim();
  if (body.startsWith('```')) {
    const newline = body.indexOf('\n');
    if (newline < 0 || !body.endsWith('\n```')) return null;
    if (!['', 'js', 'javascript'].includes(body.slice(3, newline).trim().toLowerCase())) return null;
    body = body.slice(newline + 1, -4).trim();
  }
  if (body.startsWith('function')) {
    const open = body.indexOf('{');
    if (open < 0 || !body.endsWith('}')) return null;
    if (!/^function\s+cleanup\s*\(\s*\)$/.test(body.slice(0, open).trim())) return null;
    body = body.slice(open + 1, -1).trim();
  }
  const pieces = body.match(/\s+|[A-Za-z_$][\w$]*|'[^'\r\n]*'|"[^"\r\n]*"|===|!==|[{}();.,=]/g);
  if (!pieces || pieces.join('') !== body) return null;
  return pieces.filter(x => !/^\s+$/.test(x)).map(x => x === '"ENOENT"' ? "'ENOENT'" : x);
}
export function validateCandidate(raw) {
  const tokens = tokenize(raw);
  if (!tokens) return null;
  for (const previous of ['previous', 'saved', 'prior', 'original']) for (const error of ['error', 'err', 'e']) {
    for (const elseBraces of [true, false]) for (const errorBraces of [true, false]) for (const reverse of [false, true]) {
      const remove = `try { unlinkSync(config); } catch (${error}) { if (${error}.code !== 'ENOENT') ${errorBraces ? `{ throw ${error}; }` : `throw ${error};`} }`;
      const restore = `writeFileSync(config, ${previous});`;
      const branch = reverse ? `if (${previous} !== null) { ${restore} } else { ${remove} }`
        : `if (${previous} === null) { ${remove} } else ${elseBraces ? `{ ${restore} }` : restore}`;
      // Support only two provably equivalent, enumerated branch orders; never execute raw model text.
      const body = `const ${previous} = readOverride();\ntry {\n  checkOverride();\n} finally {\n  ${branch}\n}`;
      if (JSON.stringify(tokens) === JSON.stringify(tokenize(body))) {
        const normalized = body.split('\n').map(line => '  ' + line).join('\n');
        const candidate = source.slice(0, start) + normalized + source.slice(end);
        return { body, candidate, rawSha256: hash(raw), candidateSha256: hash(candidate) };
      }
    }
  }
  return null;
}

export function candidateDiagnostic(raw) {
  const tokens = tokenize(raw);
  return { rawSha256: typeof raw === 'string' ? hash(raw) : null, byteLength: typeof raw === 'string' ? Buffer.byteLength(raw) : 0,
    category: tokens ? 'OUTSIDE_REVIEWED_GRAMMAR' : 'UNTOKENIZABLE_OR_TOO_LONG', tokenCount: tokens?.length ?? null,
    automaticRetry: false };
}
