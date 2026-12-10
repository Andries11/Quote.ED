import { Tracker } from './Tracker.js';

export type Result<T = unknown> = { ok: true; value: T } | { ok: false; message: string };

/** Error whose message is safe and friendly enough to show a non-technical user. */
export class UiError extends Error {}

/** Methods that only read; not worth a line in the activity trail. */
const READ_ONLY = new Set(['search', 'get', 'load', 'calculate', 'status', 'pending', 'history', 'getMaterials', 'recent', 'summary', 'list']);

/** The only class that talks to the preload bridge. Everything else uses typed calls from here. */
export class ApiClient {
  private unwrap<T>(r: Result<T>): T {
    if (!r.ok) throw new UiError(r.message);
    return r.value;
  }
  /**
   * Calls a service method in the main process. Anything that changes data is also noted in the diagnostics log, by name only (#97).
   * @param service the service name, for example "QuoteService"
   * @param method the method name, for example "issue"
   * @param args the arguments (never logged)
   * @returns the value the service returned
   */
  async call<T>(service: string, method: string, ...args: unknown[]): Promise<T> {
    const r = await window.lq.call(service, method, ...args) as Result<T>;
    if (service !== 'DiagnosticsService' && !READ_ONLY.has(method)) Tracker.send(r.ok ? 'action' : 'error', `${service}.${method}`, r.ok ? undefined : 'failed');
    return this.unwrap(r);
  }
  async pdf(kind: 'quote' | 'invoice', id: number, action: 'preview' | 'save'): Promise<string | null> { return this.unwrap(await window.lq.pdf(kind, id, action)); }
  async pickLogo(): Promise<string | null> { return this.unwrap(await window.lq.pickLogo()); }
  async createBackup(): Promise<string | null> { return this.unwrap(await window.lq.createBackup()); }
  async restoreBackup(): Promise<boolean> { return this.unwrap(await window.lq.restoreBackup()); }
  async openDataFolder(): Promise<void> { this.unwrap(await window.lq.openDataFolder()); }
  async exportDiagnostics(): Promise<string | null> { Tracker.send('action', 'exportDiagnostics'); return this.unwrap(await window.lq.exportDiagnostics()); }
  async openLogFolder(): Promise<void> { this.unwrap(await window.lq.openLogFolder()); }
  /**
   * Opens one of the two user guides in the system PDF viewer.
   * @param language 'en' for English or 'af' for Afrikaans
   */
  async openGuide(language: 'en' | 'af'): Promise<void> { this.unwrap(await window.lq.openGuide(language)); }
}
