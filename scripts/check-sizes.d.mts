/** Problems with the production dependency list (empty when it matches the approved list). */
export function checkDependencies(pkg: { dependencies?: Record<string, string> }, budgets: { productionDependencies: Record<string, string> }): string[];
/** Problems with the size of a source folder. */
export function checkSourceSize(dir: string, budgetKB: number): string[];
/** Problems with the size of the built installer (a missing installer is "unverified"). */
export function checkInstaller(dir: string, budgetMB: number): string[];
/** Size of one file in bytes with every CRLF counted as one byte. */
export function lfBytes(file: string): number;
