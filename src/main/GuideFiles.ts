import { join } from 'node:path';
import { ValidationError } from '../domain/errors';

/** The languages the user guide exists in. */
export type GuideLanguage = 'en' | 'af';

/** The ONLY guide files the app can open, by language. No file name or path ever comes from the screen (ticket #171). */
export const GUIDE_FILES: Readonly<Record<GuideLanguage, string>> = { en: 'QuoteED-UserGuide-EN.pdf', af: 'QuoteED-UserGuide-AF.pdf' };

/**
 * Finds the two user-guide PDFs that ship with the app (as installer resources, because a PDF viewer cannot open a file from inside app.asar).
 */
export class GuideFiles {
  /** @param folder where the PDFs are: `<resources>/user-guide` in the installed app, `docs/user-guide` in a development run */
  constructor(private readonly folder: string) {}

  /**
   * Checks a value that came from the screen.
   * @param value what the screen sent
   * @returns the language when it is exactly "en" or "af"
   * @throws ValidationError("Unknown guide.") for anything else (a path, a number, nothing)
   */
  static language(value: unknown): GuideLanguage {
    if (value === 'en' || value === 'af') return value;
    throw new ValidationError('Unknown guide.');
  }

  /**
   * @param language the guide language
   * @returns the full path of that guide's PDF
   */
  pathFor(language: GuideLanguage): string { return join(this.folder, GUIDE_FILES[language]); }
}
