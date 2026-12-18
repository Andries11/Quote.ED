import { join } from 'node:path';

/** The name users see: window title, page titles, dialogs, installer, shortcuts (ticket #111, owner: "Quote.ED"). */
export const APP_NAME = 'Quote.ED';

/**
 * The data folder under AppData used since v0.5.0, pinned so a later rename of the product can never move it (#111).
 * CORRECTED (#183): #111 assumed earlier versions used this folder too. They did not: v0.4.0 and earlier used `leather-quoting-system`
 * (see `PRE_V05_DATA_FOLDER` in `dataFolder.ts`), which is why v0.5.0 looked empty after the update. Start-up now looks in both folders.
 */
export const LEGACY_DATA_FOLDER = 'Leather Quoting System';

/**
 * Where the app's data folder must be, so a rename of the product never moves existing data.
 * @param appData the user's AppData folder (Electron's `appData` path)
 * @param hasUserDataSwitch true when the app was started with `--user-data-dir` (the tests do this); that choice always wins
 * @returns the folder to use, or null to leave Electron's own choice alone
 */
export function userDataOverride(appData: string, hasUserDataSwitch: boolean): string | null {
  return hasUserDataSwitch ? null : join(appData, LEGACY_DATA_FOLDER);
}
