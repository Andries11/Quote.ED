/** Problems with the production dependency list (empty when it matches the approved list). */
export function checkDependencies(pkg: { dependencies?: Record<string, string> }, budgets: { productionDependencies: Record<string, string> }): string[];
/** Problems with the size of a source folder. */
export function checkSourceSize(dir: string, budgetKB: number): string[];
/** Problems with the size of the built installer (a missing installer is "unverified"). */
export function checkInstaller(dir: string, budgetMB: number): string[];
/** Size of one file in bytes with every CRLF counted as one byte. */
export function lfBytes(file: string): number;
/** The sizes as they are now ("src/ 437 of 500 KB; <installer> 130.1 of 140 MB"), printed when every budget holds (#209). */
export function sizeReport(dir: string, installerDir: string | null, budgets: { srcKB: number; installerMB: number }): string;
