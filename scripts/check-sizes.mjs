// Size budget checks (ticket #165). Budgets live in docs/bloat-budgets.json. Used by tests/bloatBudget.test.ts and by CI after the installer is built.
// Usage: node scripts/check-sizes.mjs [--installer <folder with the built .exe>]      Exit 0: within budget. Exit 1: over budget or unverified.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Compares the production dependencies in package.json with the approved list.
 * @param {{dependencies?: Record<string,string>}} pkg the parsed package.json
 * @param {{productionDependencies: Record<string,string>}} budgets the parsed docs/bloat-budgets.json
 * @returns {string[]} problems, empty when the lists match
 */
export function checkDependencies(pkg, budgets) {
  const have = Object.keys(pkg.dependencies ?? {}), approved = Object.keys(budgets.productionDependencies);
  return [
    ...have.filter(d => !approved.includes(d)).map(d => `Production dependency "${d}" is not approved: add it with a reason to docs/bloat-budgets.json (owner decision).`),
    ...approved.filter(d => !have.includes(d)).map(d => `"${d}" is approved but no longer a production dependency: remove it from docs/bloat-budgets.json.`),
  ];
}

/**
 * Adds up the size of every file under a folder. Line endings are counted as one byte (CRLF as LF), so Windows CI and Linux give the same number (ticket #257).
 * @param {string} dir the folder
 * @returns {number} bytes
 */
function folderBytes(dir) {
  let total = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    total += e.isDirectory() ? folderBytes(p) : e.isFile() ? lfBytes(p) : 0;
  }
  return total;
}

/**
 * Size of one file with every CRLF counted as a single byte.
 * @param {string} file the file
 * @returns {number} bytes
 */
export function lfBytes(file) {
  const buf = readFileSync(file);
  let n = buf.length;
  for (let i = 0; i < buf.length - 1; i++) if (buf[i] === 13 && buf[i + 1] === 10) n--;
  return n;
}

/**
 * @param {string} dir the source folder, for example "src"
 * @param {number} budgetKB the most it may take, in kilobytes
 * @returns {string[]} problems, empty when within budget
 */
export function checkSourceSize(dir, budgetKB) {
  const kb = Math.ceil(folderBytes(dir) / 1024);
  return kb > budgetKB ? [`${dir}/ is ${kb} KB, over the budget of ${budgetKB} KB: raise it in docs/bloat-budgets.json only with the owner's approval.`] : [];
}

/**
 * @param {string} dir the folder holding the built installer (an .exe)
 * @param {number} budgetMB the most the installer may take, in megabytes
 * @returns {string[]} problems; a missing installer is reported as unverified
 */
export function checkInstaller(dir, budgetMB) {
  let exes = [];
  try { exes = readdirSync(dir).filter(f => f.toLowerCase().endsWith('.exe')); } catch { /* handled below */ }
  if (exes.length === 0) return [`No installer (.exe) found in ${dir}: size unverified.`];
  return exes.flatMap(f => {
    const mb = statSync(join(dir, f)).size / 1048576;
    return mb > budgetMB ? [`${f} is ${mb.toFixed(1)} MB, over the budget of ${budgetMB} MB: raise it in docs/bloat-budgets.json only with the owner's approval.`] : [];
  });
}

/**
 * The sizes as they are now, printed when every budget holds, so each CI log shows the room left (ticket #209).
 * @param {string} dir the source folder, for example "src"
 * @param {string | null} installerDir the folder holding the built installer, or null when the installer is not checked
 * @param {{srcKB: number, installerMB: number}} budgets the budgets from docs/bloat-budgets.json
 * @returns {string} for example "src/ 437 of 500 KB; Quote.ED-Setup-0.5.1.exe 130.1 of 140 MB"
 */
export function sizeReport(dir, installerDir, budgets) {
  const exes = installerDir === null ? [] : readdirSync(installerDir).filter(f => f.toLowerCase().endsWith('.exe'));
  return [`${dir}/ ${Math.ceil(folderBytes(dir) / 1024)} of ${budgets.srcKB} KB`,
    ...exes.map(f => `${f} ${(statSync(join(installerDir, f)).size / 1048576).toFixed(1)} of ${budgets.installerMB} MB`)].join('; ');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const budgets = JSON.parse(readFileSync('docs/bloat-budgets.json', 'utf8'));
  const i = process.argv.indexOf('--installer');
  const problems = [
    ...checkDependencies(JSON.parse(readFileSync('package.json', 'utf8')), budgets),
    ...checkSourceSize('src', budgets.srcKB),
    ...(i >= 0 ? checkInstaller(process.argv[i + 1] ?? 'release', budgets.installerMB) : []),
  ];
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
  console.log(`Size budgets OK${i >= 0 ? ' (installer included)' : ''}: ${sizeReport('src', i >= 0 ? process.argv[i + 1] ?? 'release' : null, budgets)}.`);
}
