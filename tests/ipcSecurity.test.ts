// Requirements under test come from GitHub issue #8 "Validate IPC senders before privileged main-process operations":
//   R1  A shared sender check on EVERY privileged IPC handler, allowing only the expected application window and its trusted local main frame.
//   R2  Reject unexpected frame URLs/origins and requests after the window is destroyed.
//   R3  Service and method exposure is an explicit allowlist, not renderer-supplied names + prototype inspection.
//   R4  Untrusted senders/frames cannot invoke data, file, backup, restore or PDF operations; normal UI calls continue to work.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Logger } from '../src/infra/Logger';
import { CHANNELS } from '../src/shared/ipc';
import { SenderGuard, SenderEvent } from '../src/main/SenderGuard';
import { IPC_ALLOWLIST } from '../src/main/ipcAllowlist';
import { IpcRouter } from '../src/main/IpcRouter';
import { IpcRegistrar } from '../src/main/IpcRegistrar';
import { customerInput, memoryApp, seedQuote } from './helpers';

const INDEX = join(process.cwd(), 'dist', 'ui', 'index.html');
const APP_URL = pathToFileURL(INDEX).href;
const WINDOW_ID = 7;

const event = (over: { id?: number; destroyed?: boolean; frame?: { url: string; parent: unknown | null } | null } = {}): SenderEvent => ({
  sender: { id: over.id ?? WINDOW_ID, isDestroyed: () => over.destroyed ?? false },
  senderFrame: over.frame === undefined ? { url: `${APP_URL}#/dashboard`, parent: null } : over.frame,
});

describe('R1/R2 SenderGuard: only the app window and its trusted local main frame', () => {
  const guard = new SenderGuard(() => WINDOW_ID, INDEX);

  it('accepts the app window, main frame, app page (any #route)', () => {
    expect(guard.isTrusted(event())).toBe(true);
    expect(guard.isTrusted(event({ frame: { url: `${APP_URL}#/quotes/12/edit`, parent: null } }))).toBe(true);
    expect(guard.isTrusted(event({ frame: { url: APP_URL, parent: null } }))).toBe(true);
  });

  it.each([
    ['another webContents', event({ id: 99 })],
    ['a destroyed sender', event({ destroyed: true })],
    ['a missing frame', event({ frame: null })],
    ['a sub-frame (has a parent)', event({ frame: { url: APP_URL, parent: {} } })],
    ['a remote https page', event({ frame: { url: 'https://evil.example/index.html', parent: null } })],
    ['a different local file', event({ frame: { url: pathToFileURL(join(process.cwd(), 'dist', 'ui', 'other.html')).href, parent: null } })],
    ['the app page with a query string', event({ frame: { url: `${APP_URL}?x=1`, parent: null } })],
    ['about:blank', event({ frame: { url: 'about:blank', parent: null } })],
    ['a data: URL', event({ frame: { url: 'data:text/html,<script>1</script>', parent: null } })],
    ['an unparseable URL', event({ frame: { url: 'not a url', parent: null } })],
    // PR #10 review: trust EXACTLY the app page. Only the normal empty-host form file:///... is allowed.
    ['the app page via file://localhost/... (a host form of the same file)', event({ frame: { url: APP_URL.replace('file:///', 'file://localhost/'), parent: null } })],
    ['the app page via an uppercase LOCALHOST host', event({ frame: { url: APP_URL.replace('file:///', 'file://LOCALHOST/'), parent: null } })],
    ['the app page written with a single slash (file:/...)', event({ frame: { url: APP_URL.replace('file:///', 'file:/'), parent: null } })],
    ['the same path on another host (file://server/...)', event({ frame: { url: APP_URL.replace('file:///', 'file://server/'), parent: null } })],
    // Review comment on PR #61 (#75): still ONLY the exact app page, whatever tricks the URL uses.
    ['a UNC-style URL (file:////server/share/...)', event({ frame: { url: APP_URL.replace('file:///', 'file:////server/share/'), parent: null } })],
    ['percent-encoded dot segments that lead to another file', event({ frame: { url: APP_URL.replace('index.html', 'sub/%2e%2e/other.html'), parent: null } })],
    ['an encoded slash inside the file name (index.html%2Fx)', event({ frame: { url: `${APP_URL}%2Fx`, parent: null } })],
  ])('rejects %s', (_name, ev) => { expect(guard.isTrusted(ev)).toBe(false); });

  it('rejects everything once the window is destroyed or does not exist (R2)', () => {
    expect(new SenderGuard(() => null, INDEX).isTrusted(event())).toBe(false);
  });
});

describe('R3 explicit allowlist of service methods', () => {
  const router = () => { const app = memoryApp(); return new IpcRouter(app.ipcServices, IPC_ALLOWLIST, new Logger(null)); };

  it('calls an allowlisted method', async () => {
    expect(await router().dispatch('CustomerService', 'create', [customerInput()])).toMatchObject({ ok: true, value: { name: 'Thandi Nkosi' } });
  });
  it.each([
    // CHANGED for #316: CustomerService.get is now allowlisted (a draft's customer past the 500-row list is read by id), so the example
    // of a real public method that is NOT on the allowlist is now ProductService.get. Same requirement, another method.
    ['a real public method that is not on the allowlist', 'ProductService', 'get'],
    ['a public method on PdfService', 'PdfService', 'renderQuote'],
    ['a service that is not exposed', 'BackupService', 'restoreBackup'],
    ['an inherited prototype method', 'CustomerService', 'hasOwnProperty'],
    ['toString', 'CustomerService', 'toString'],
    ['__proto__ as service', '__proto__', 'toString'],
    ['constructor', 'CustomerService', 'constructor'],
  ])('rejects %s', async (_n, s, m) => {
    expect(await router().dispatch(s, m, [])).toEqual({ ok: false, message: 'Unknown operation.' });
  });
  it('allowlist only names services and methods that exist (no stale entries)', () => {
    const app = memoryApp();
    for (const [service, methods] of Object.entries(IPC_ALLOWLIST)) {
      expect(Object.keys(app.ipcServices), `service ${service}`).toContain(service);
      for (const m of methods) expect(typeof (app.ipcServices[service] as Record<string, unknown>)[m], `${service}.${m}`).toBe('function');
    }
  });
});

describe('R3 (PR #10 review) the resolved method must be a real class method: no getters run, no shadowing, no Object.prototype', () => {
  let getterRuns = 0;
  class Base { inherited(): string { return 'from base'; } }
  class Svc extends Base {
    private readonly secret = 'internal';
    plain(): string { return `ok:${this.secret}`; }                          // normal class method; `this` must be the service
    get viaGetter(): () => string { getterRuns++; return () => 'getter result'; } // accessor
    shadowed(): string { return 'real'; }
  }
  const make = (service: object, allow: string[]) => new IpcRouter({ Svc: service }, { Svc: allow }, new Logger(null));
  const UNKNOWN = { ok: false, message: 'Unknown operation.' };

  it('an ordinary allowlisted class method runs with this = the service', async () => {
    expect(await make(new Svc(), ['plain']).dispatch('Svc', 'plain', [])).toEqual({ ok: true, value: 'ok:internal' });
  });
  it('a method inherited from a base CLASS is allowed (services may use inheritance)', async () => {
    expect(await make(new Svc(), ['inherited']).dispatch('Svc', 'inherited', [])).toEqual({ ok: true, value: 'from base' });
  });
  it('an allowlisted name that is a GETTER is refused and the getter is never executed', async () => {
    getterRuns = 0;
    expect(await make(new Svc(), ['viaGetter']).dispatch('Svc', 'viaGetter', [])).toEqual(UNKNOWN);
    expect(getterRuns).toBe(0);
  });
  it('an instance property that SHADOWS an allowlisted class method is refused (the shadow is not called)', async () => {
    const svc = new Svc();
    let evilRuns = 0;
    (svc as unknown as Record<string, unknown>).shadowed = () => { evilRuns++; return 'evil'; };
    expect(await make(svc, ['shadowed']).dispatch('Svc', 'shadowed', [])).toEqual(UNKNOWN);
    expect(evilRuns).toBe(0);
  });
  it('a function that exists only as an own property of the instance is refused', async () => {
    expect(await make({ fn: () => 'x' }, ['fn']).dispatch('Svc', 'fn', [])).toEqual(UNKNOWN);
  });
  it.each(['toString', 'hasOwnProperty', 'valueOf', 'constructor', '__proto__'])('Object.prototype member "%s" is refused even if it were allowlisted by mistake', async name => {
    expect(await make(new Svc(), [name]).dispatch('Svc', name, [])).toEqual(UNKNOWN);
  });
  it('the real services have every allowlisted method as a prototype data method, and none are own properties (why "must be an own property" cannot be required)', () => {
    const app = memoryApp();
    for (const [service, methods] of Object.entries(IPC_ALLOWLIST)) for (const m of methods) {
      const instance = app.ipcServices[service];
      expect(Object.prototype.hasOwnProperty.call(instance, m), `${service}.${m} own`).toBe(false);
      expect(typeof Object.getOwnPropertyDescriptor(Object.getPrototypeOf(instance), m)?.value, `${service}.${m} on prototype`).toBe('function');
    }
  });
});

describe('R4 normal UI calls keep working: every call the UI makes is allowlisted', () => {
  it('parses src/ui/js/core/Services.ts and checks each service.method', () => {
    const src = readFileSync('src/ui/js/core/Services.ts', 'utf8');
    const calls: [string, string][] = [];
    for (const m of src.matchAll(/'(\w+Service)',\s*(?:active \? '(\w+)' : '(\w+)'|'(\w+)')/g)) {
      for (const method of [m[2], m[3], m[4]]) if (method) calls.push([m[1], method]);
    }
    expect(calls.length).toBeGreaterThan(25); // sanity: the parser actually found the UI's calls
    for (const [service, method] of calls) expect(IPC_ALLOWLIST[service], `${service}.${method} must be allowlisted`).toContain(method);
  });
});

describe('R1/R4 every privileged handler rejects untrusted senders', () => {
  const setup = () => {
    const app = memoryApp();
    const logger = new Logger(null);
    const router = new IpcRouter(app.ipcServices, IPC_ALLOWLIST, logger);
    const files = { pickLogo: vi.fn(async () => ({ ok: true as const, value: null })), previewPdf: vi.fn(async () => ({ ok: true as const, value: 'p' })), savePdf: vi.fn(async () => ({ ok: true as const, value: null })),
      createBackup: vi.fn(async () => ({ ok: true as const, value: null })), restoreBackup: vi.fn(async () => ({ ok: true as const, value: true })), openDataFolder: vi.fn(async () => ({ ok: true as const, value: 'd' })),
      exportDiagnostics: vi.fn(async () => ({ ok: true as const, value: null })), openLogFolder: vi.fn(async () => ({ ok: true as const, value: 'l' })), openGuide: vi.fn(async () => ({ ok: true as const, value: 'g' })) };
    const pdf = { renderQuote: vi.fn(async () => ({ fileName: 'Quote-QT-000001.pdf', folder: 'No customer', kind: 'QUOTE' as const, data: Buffer.from('%PDF-') })), renderInvoice: vi.fn(async () => ({ fileName: 'i.pdf', folder: 'No customer', kind: 'INVOICE' as const, data: Buffer.from('%PDF-') })) };
    const handlers = new Map<string, (e: SenderEvent, ...a: unknown[]) => Promise<unknown>>();
    const guard = new SenderGuard(() => WINDOW_ID, INDEX);
    new IpcRegistrar({ guard, router, files, pdf, logger }).register({ handle: (c, l) => { handlers.set(c, l as never); } });
    return { app, files, pdf, handlers };
  };
  const DENIED = { ok: false, message: 'Request not allowed.' };
  const bad = [event({ id: 99 }), event({ frame: { url: 'https://evil.example/', parent: null } }), event({ frame: { url: APP_URL, parent: {} } }), event({ destroyed: true })];
  const ARGS: Record<string, unknown[]> = {
    [CHANNELS.call]: ['CustomerService', 'create', [customerInput()]], [CHANNELS.pickLogo]: [], [CHANNELS.pdf]: ['quote', 1, 'save'],
    [CHANNELS.createBackup]: [], [CHANNELS.restoreBackup]: [], [CHANNELS.openDataFolder]: [],
    [CHANNELS.exportDiagnostics]: [], [CHANNELS.openLogFolder]: [], [CHANNELS.openGuide]: ['en'],   // #97, #171
  };

  it('registers a handler for every channel in the shared contract', () => {
    expect([...setup().handlers.keys()].sort()).toEqual(Object.values(CHANNELS).sort());
  });

  it.each(Object.values(CHANNELS))('%s: untrusted senders get "Request not allowed." and nothing runs', async (channel) => {
    for (const ev of bad) {
      const { app, files, pdf, handlers } = setup();
      expect(await handlers.get(channel)!(ev, ...ARGS[channel]), `${channel} with ${JSON.stringify(ev.senderFrame)}`).toEqual(DENIED);
      for (const fn of [...Object.values(files), ...Object.values(pdf)]) expect(fn).not.toHaveBeenCalled();
      expect(app.customerService.search('')).toHaveLength(0); // the data call did not run either
    }
  });

  it('trusted senders still work: data call, PDF preview/save, backup, restore, logo, data folder', async () => {
    const { app, files, pdf, handlers } = setup();
    const { quote } = seedQuote(app);
    const ok = event();
    expect(await handlers.get(CHANNELS.call)!(ok, 'CustomerService', 'create', [customerInput({ name: 'Via IPC' })])).toMatchObject({ ok: true, value: { name: 'Via IPC' } });
    await handlers.get(CHANNELS.pdf)!(ok, 'quote', quote.id, 'preview');
    expect(pdf.renderQuote).toHaveBeenCalledWith(quote.id); expect(files.previewPdf).toHaveBeenCalledTimes(1);
    await handlers.get(CHANNELS.pdf)!(ok, 'invoice', 5, 'save');
    expect(pdf.renderInvoice).toHaveBeenCalledWith(5); expect(files.savePdf).toHaveBeenCalledTimes(1);
    await handlers.get(CHANNELS.createBackup)!(ok); expect(files.createBackup).toHaveBeenCalled();
    await handlers.get(CHANNELS.restoreBackup)!(ok); expect(files.restoreBackup).toHaveBeenCalled();
    await handlers.get(CHANNELS.pickLogo)!(ok); expect(files.pickLogo).toHaveBeenCalled();
    await handlers.get(CHANNELS.openDataFolder)!(ok); expect(files.openDataFolder).toHaveBeenCalled();
    await handlers.get(CHANNELS.exportDiagnostics)!(ok); expect(files.exportDiagnostics).toHaveBeenCalled();
    await handlers.get(CHANNELS.openLogFolder)!(ok); expect(files.openLogFolder).toHaveBeenCalled();
    await handlers.get(CHANNELS.openGuide)!(ok, 'en'); expect(files.openGuide).toHaveBeenCalledWith('en');
  });

  it('rejects a malformed PDF request even from a trusted sender', async () => {
    const { handlers, pdf } = setup();
    expect(await handlers.get(CHANNELS.pdf)!(event(), 'nope', 1, 'save')).toMatchObject({ ok: false });
    expect(await handlers.get(CHANNELS.pdf)!(event(), 'quote', 1.5, 'save')).toMatchObject({ ok: false });
    expect(pdf.renderQuote).not.toHaveBeenCalled();
  });

  // ticket #261/#265: the PDF channel uses the same id rule as every data call (a safe whole number of at least 1)
  // and answers a bad request with the friendly validation message, not an "unexpected error" log entry.
  it('#265: PDF ids 0, negative and unsafe are refused with "Bad request." (not the unexpected-error path)', async () => {
    const { handlers, pdf } = setup();
    for (const bad of [0, -1, 2 ** 60, NaN, '1']) {
      expect(await handlers.get(CHANNELS.pdf)!(event(), 'quote', bad, 'save')).toEqual({ ok: false, message: 'Bad request.' });
      expect(await handlers.get(CHANNELS.pdf)!(event(), 'invoice', bad, 'preview')).toEqual({ ok: false, message: 'Bad request.' });
    }
    expect(pdf.renderQuote).not.toHaveBeenCalled(); expect(pdf.renderInvoice).not.toHaveBeenCalled();
  });
});
