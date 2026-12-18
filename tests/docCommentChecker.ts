// The doc-comment checker shared by tests/docComments.test.ts and tests/quoteServiceDocs.test.ts (moved out of the test file for #302,
// so importing it no longer runs the whole doc-comment suite a second time). The rules it checks are described in tests/docComments.test.ts.
import { readFileSync } from 'node:fs';

export const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');

const CLASS = /^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+(\w+)/;
const METHOD = /^ {2}(?:(?:private|public|protected|static|async|readonly|override)\s+)*(?:(?:get|set)\s+)?(constructor|[A-Za-z_]\w*)\s*(?:<[^>(]*>)?\s*\(/;     // an optional <T> after the name: generic methods count too
const NOT_METHODS = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'super', 'UNIQUE']);   // UNIQUE( is SQL inside a template string, not a method

/** Reads the text of the parameter list starting at the "(" of `lines[i]` (it may continue on later lines) and what follows it up to the "{". */
function signature(lines: string[], i: number): { params: string; returns: string | null } {
  let text = lines.slice(i, i + 12).join('\n');
  const open = text.indexOf('(');
  let depth = 0, end = -1;
  for (let k = open; k < text.length; k++) { if (text[k] === '(') depth++; else if (text[k] === ')' && --depth === 0) { end = k; break; } }
  const params = text.slice(open + 1, end);
  const after = text.slice(end + 1);
  const m = /^\s*:\s*([^{;]+?)\s*[{;]/.exec(after);       // a method body starts with {, an interface member ends with ;
  return { params, returns: m ? m[1] : null };
}
function paramNames(params: string): string[] {
  const parts: string[] = []; let depth = 0, cur = '';
  // An arrow's > is not a closing bracket, so "=>" is replaced before the brackets are counted (#148).
  for (const ch of params.replace(/=>/g, '=_')) { if ('(<[{'.includes(ch)) depth++; if (')>]}'.includes(ch)) depth--; if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch; }
  if (cur.trim()) parts.push(cur);
  return parts.map(p => p.replace(/\/\*.*?\*\//g, '').replace(/^\s*(?:(?:public|private|protected|readonly)\s+)+/, '')).map(p => /^\s*(?:\.\.\.)?(\w+)/.exec(p)?.[1] ?? '').filter(Boolean);
}
/** The doc comment directly above line i, or null. */
function docAbove(lines: string[], i: number): string | null {
  let j = i - 1;
  if (j < 0 || !lines[j].trim().endsWith('*/')) return null;
  let k = j; while (k >= 0 && !lines[k].trim().startsWith('/**')) k--;
  return k < 0 ? null : lines.slice(k, j + 1).join('\n');
}

export function docProblems(file: string): string[] {
  const lines = read(file).split('\n'); const out: string[] = [];
  lines.forEach((line, i) => {
    const c = CLASS.exec(line);
    if (c && !docAbove(lines, i)) out.push(`${file}:${i + 1} class ${c[1]} has no doc comment`);
    const m = METHOD.exec(line);
    if (!m || NOT_METHODS.has(m[1])) return;
    const name = m[1], where = `${file}:${i + 1} ${name}()`;
    const doc = docAbove(lines, i);
    if (!doc) { out.push(`${where} has no doc comment`); return; }
    const sig = signature(lines, i);
    for (const p of paramNames(sig.params)) if (!new RegExp(`@param\\s+${p}\\b`).test(doc)) out.push(`${where}: @param ${p} is missing`);
    if (name !== 'constructor') {
      if (sig.returns === null) out.push(`${where} does not declare its return type`);
      else if (!/^(void|Promise<void>)$/.test(sig.returns) && !/@returns?\b/.test(doc)) out.push(`${where}: @returns is missing`);
    }
  });
  return out;
}
