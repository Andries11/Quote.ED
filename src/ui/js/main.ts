import { ApiClient } from './core/ApiClient.js';
import { Services } from './core/Services.js';
import { Notifier } from './core/Notifier.js';
import { Tracker } from './core/Tracker.js';
import { Router } from './core/Router.js';
import { SyncWatch } from './core/SyncWatch.js';
import { h } from './core/dom.js';
import { blocksNumberKey, isPlainAmount } from './core/NumberKeys.js';
import { ThemeButton } from './core/ThemeButton.js';
import { ThemeStore } from './core/ThemeChoice.js';
import { OverdueView } from './views/OverdueView.js';
import { OverdueCustomerView } from './views/OverdueCustomerView.js';
import { DashboardView } from './views/DashboardView.js';
import { CustomersView } from './views/CustomersView.js';
import { ProductsView } from './views/ProductsView.js';
import { MaterialsView } from './views/MaterialsView.js';
import { QuotesView } from './views/QuotesView.js';
import { QuoteBuilderView } from './views/QuoteBuilderView.js';
import { QuoteDetailView } from './views/QuoteDetailView.js';
import { JobCardsView } from './views/JobCardsView.js';
import { InvoicesView } from './views/InvoicesView.js';
import { FinanceView } from './views/FinanceView.js';
import { InvoiceDetailView } from './views/InvoiceDetailView.js';
import { SettingsView } from './views/SettingsView.js';
import { BackupView } from './views/BackupView.js';
import { HelpView } from './views/HelpView.js';
import { WhatsNewPrompt } from './views/WhatsNewPrompt.js';
import { PromisePrompt } from './views/PromisePrompt.js';

/** UI composition root. No login: the first thing rendered is the Dashboard (spec §2.2). */
class App {
  private readonly nav = document.getElementById('nav')!;
  private readonly links = new Map<string, HTMLElement>();

  /** Makes every number box refuse "e", "+" and "-" when typed, and pasted text that is not a plain amount (#562). */
  private guardNumberBoxes(): void {
    const isNumberBox = (t: EventTarget | null): boolean => t instanceof HTMLInputElement && t.type === 'number';
    document.addEventListener('keydown', ev => { if (isNumberBox(ev.target) && blocksNumberKey(ev.key, ev.ctrlKey || ev.metaKey)) ev.preventDefault(); }, true);
    document.addEventListener('paste', ev => { if (isNumberBox(ev.target) && !isPlainAmount(ev.clipboardData?.getData('text') ?? '')) ev.preventDefault(); }, true);
  }

  start(): void {
    document.getElementById('topbar')!.append(new ThemeButton(document.documentElement, ThemeStore.lazy(() => localStorage)).element());   // Light / Dark / System (#197)
    const router = new Router(document.getElementById('view')!, key => this.highlight(key));
    this.guardNumberBoxes();   // number boxes refuse e, + and - (#562)
    const ctx = { services: new Services(new ApiClient()), notify: new Notifier(document.getElementById('toasts')!), router };
    router.bind(ctx);
    Tracker.watchErrors();
    router
      .add('/dashboard', 'dashboard', c => new DashboardView(c))
      .add('/overdue', 'dashboard', c => new OverdueView(c))
      .add('/overdue/:id', 'dashboard', (c, [id]) => new OverdueCustomerView(c, Number(id)))
      .add('/quotes', 'quotes', c => new QuotesView(c))
      .add('/quotes/new', 'quotes', c => new QuoteBuilderView(c))
      .add('/quotes/:id/edit', 'quotes', (c, [id]) => new QuoteBuilderView(c, Number(id)))
      .add('/quotes/:id', 'quotes', (c, [id]) => new QuoteDetailView(c, Number(id)))
      .add('/jobs', 'jobs', c => new JobCardsView(c))
      .add('/invoices', 'invoices', c => new InvoicesView(c))
      .add('/finance', 'finance', c => new FinanceView(c))
      .add('/invoices/:id', 'invoices', (c, [id]) => new InvoiceDetailView(c, Number(id)))
      .add('/customers', 'customers', c => new CustomersView(c))
      .add('/products', 'products', c => new ProductsView(c))
      .add('/materials', 'materials', c => new MaterialsView(c))
      .add('/settings', 'settings', c => new SettingsView(c))
      .add('/backup', 'backup', c => new BackupView(c))
      .add('/help', 'help', c => new HelpView(c));
    this.buildNav();
    router.start();
    new SyncWatch(ctx, () => router.refresh()).start();   // redraws lists when another PC's changes arrive (#384)
    // The "what's new" window (first start after an update) goes first; the promised-date window waits for a start without one, so two windows never stack (#248).
    void new WhatsNewPrompt(ctx).show().then(shown => { if (!shown) return new PromisePrompt(ctx).show(); });
  }

  private buildNav(): void {
    const items: [string, string, string][] = [['dashboard', '/dashboard', 'Dashboard'], ['quotes', '/quotes', 'Quotes'], ['jobs', '/jobs', 'Job cards'], ['invoices', '/invoices', 'Invoices'], ['customers', '/customers', 'Customers'],
      ['products', '/products', 'Products'], ['materials', '/materials', 'Materials'], ['finance', '/finance', 'Sales & profit'], ['settings', '/settings', 'Business settings'], ['backup', '/backup', 'Backup & restore'], ['help', '/help', 'Help']];
    for (const [key, path, label] of items) {
      const a = h('a', { href: `#${path}` }, label);
      this.links.set(key, a);
      this.nav.append(a);
    }
  }

  private highlight(key: string): void {
    this.links.forEach((el, k) => (k === key ? el.setAttribute('aria-current', 'page') : el.removeAttribute('aria-current')));
  }
}

new App().start();
