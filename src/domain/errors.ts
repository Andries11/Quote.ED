/** Raised for any business-rule or input violation. Safe to show in the UI. */
export class ValidationError extends Error {
  constructor(message: string, public readonly field?: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends Error {
  /** The id that was looked for; kept for the log, not shown to the user (#533). */
  readonly entityId: number | string;
  constructor(entity: string, id: number | string) {
    super(`That ${entity.toLowerCase()} was not found. It may have been deleted, or changed on another PC. Go back to the list and try again.`);
    this.entityId = id;
    this.name = 'NotFoundError';
  }
}

/** The file is a database, but not this app's: another program's, or damaged so that it no longer carries our identity mark (#81). Nothing is changed. */
export class ForeignDatabaseError extends Error {
  constructor() {
    super('This file is not a Quote.ED database, so the app did not open it. Your data has not been changed.');
    this.name = 'ForeignDatabaseError';
  }
}

/** The database file was saved by a NEWER version of the app than the one running (#29). Nothing is changed in that case. */
export class NewerDatabaseError extends Error {
  constructor(readonly foundVersion: number, readonly supportedVersion: number) {
    super('This data was saved by a newer version of the app. Please install the newer version, or restore an older backup. Your data has not been changed.');
    this.name = 'NewerDatabaseError';
  }
}
