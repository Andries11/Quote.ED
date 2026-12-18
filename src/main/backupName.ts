const two = (n: number): string => String(n).padStart(2, '0');

/** The suggested backup file name: app name, then the LOCAL date and time to the minute, so backups sort by time and never collide on one day. */
export function backupFileName(when: Date): string {
  return `QuoteED-backup-${when.getFullYear()}-${two(when.getMonth() + 1)}-${two(when.getDate())}_${two(when.getHours())}-${two(when.getMinutes())}.sqlite`;
}
