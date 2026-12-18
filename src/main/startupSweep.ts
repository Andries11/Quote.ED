import type { BackupService } from '../infra/BackupService';
import type { AppPreferences } from './AppPreferences';

/**
 * The start-up sweep of backup check copies, which hold customer data (#263). The backup scratch folder is emptied at every start. The temp
 * folder is searched for the folders that versions before #263 left behind (#280) only until that has worked once; the preferences then
 * remember it and later starts skip it (owner decision on #303, option a). Never throws: start-up must not break.
 * @param backup the backup service whose scratch folder is swept
 * @param prefs where "the old folders are gone" is remembered
 */
export function sweepAtStart(backup: Pick<BackupService, 'sweepScratch'>, prefs: AppPreferences): void {
  const done = prefs.get().oldTempSwept;
  const finished = backup.sweepScratch(!done);
  if (finished && !done) {
    try { prefs.update({ oldTempSwept: true }); } catch { /* a preferences file that cannot be written only means the next start searches again */ }
  }
}
