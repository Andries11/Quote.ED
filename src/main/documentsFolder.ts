import { existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';

/** The folder under Documents that earlier versions used for exports and backups. */
export const LEGACY_DOCUMENTS_FOLDER = 'Leather Quoting';
/** The folder under Documents the app uses now (ticket #244). */
export const NEW_DOCUMENTS_FOLDER = 'QuoteED';

/** What happened to the old folder: moved, nothing to move, both folders existed (so nothing was touched), or the rename was refused. */
export type MoveOutcome = 'moved' | 'none' | 'both-exist' | 'failed';

/**
 * Makes Documents\QuoteED the app's folder, moving the old Documents\Leather Quoting folder (exports and backups) into its place (ticket #244).
 * Safe by design: one folder rename, never a copy, a merge or a delete. If both folders exist, or the rename is refused (a file is open,
 * a sync tool holds it), nothing is lost and the caller is told which folder to use.
 * @param documents the user's Documents folder
 * @param rename the rename to use (for tests; the real one by default)
 * @returns the folder to use for exports and backups, and what happened
 */
export function moveLegacyDocumentsFolder(documents: string, rename: (from: string, to: string) => void = renameSync): { folder: string; outcome: MoveOutcome } {
  const oldFolder = join(documents, LEGACY_DOCUMENTS_FOLDER);
  const newFolder = join(documents, NEW_DOCUMENTS_FOLDER);
  if (!existsSync(oldFolder)) return { folder: newFolder, outcome: 'none' };
  if (existsSync(newFolder)) return { folder: newFolder, outcome: 'both-exist' };
  try { rename(oldFolder, newFolder); return { folder: newFolder, outcome: 'moved' }; }
  catch { return { folder: oldFolder, outcome: 'failed' }; }
}
