// Sweep #509 BUG: the argument wall (kind `searchText`, "none || text") lets null through, but the search methods only default `undefined`
// ("search(text = '')"), so null reaches `text.trim()` and the user gets "Something went wrong" instead of the full list.
// Requirement: ipcArgs.ts says search text is optional (undefined OR null accepted), so an accepted value must work like "" (list everything).
import { describe, expect, it } from 'vitest';
import { Logger } from '../src/infra/Logger';
import { IpcRouter } from '../src/main/IpcRouter';
import { IPC_ALLOWLIST } from '../src/main/ipcAllowlist';
import { customerInput, memoryApp } from './helpers';

describe('null search text behaves like an empty search (ipcArgs searchText accepts null)', () => {
  it.each(['CustomerService', 'ProductService', 'MaterialService', 'QuoteService', 'InvoiceService'])('%s.search([null]) is ok and not an error', async (svc) => {
    const app = memoryApp();
    app.customerService.create(customerInput());
    const router = new IpcRouter(app.ipcServices, IPC_ALLOWLIST, new Logger(null));
    const r = await router.dispatch(svc, 'search', [null]);
    expect(r.ok, JSON.stringify(r)).toBe(true);
  });
});
