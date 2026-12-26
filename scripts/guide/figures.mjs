// What the user guide shows for each page: how to reach it, which part of the screen to picture, and WHICH ELEMENTS get a number.
// The marks are Playwright selectors for the real elements, in numbered order; the explanation of mark N lives in text.en.mjs / text.af.mjs.
// `setup` names a step in capture.mjs that puts the app into the state to photograph (fill a quote, open a dialog ...).
// `region: 'auto'` crops a tall screen to just the marked elements (so one long screen becomes several pages); `size: [width, height]` is the window the screenshot is taken in.
const row = (n, extra = '') => `tbody tr:nth-child(${n})${extra}`;

export const FIGURES = [
  { id: 'dashboard', route: '/dashboard', covers: ['/dashboard'], size: [1200, 700], marks: [
    { sel: 'nav' }, { sel: 'a:has-text("+ New Quote")' },
    { sel: '.cards > *', nth: 0 }, { sel: '.cards > *', nth: 1 }, { sel: '.cards > *', nth: 2 }, { sel: '.cards > *', nth: 3 }, { sel: '.cards > *', nth: 4 },
    { sel: '.two-col > *', nth: 0 }, { sel: '.two-col > *', nth: 1 }, { sel: '#theme-toggle' },
  ] },
  { id: 'quotes', route: '/quotes', covers: ['/quotes'], size: [1200, 820], marks: [
    { sel: 'input[aria-label="Search quotes"]' }, { sel: 'select[aria-label="Filter by status"]' }, { sel: 'a:has-text("New quote")' },
    { sel: 'thead' }, { sel: row(3) }, { sel: row(3, ' .badge') }, { sel: row(3, ' td.num') },
  ] },
  { id: 'quote-top', route: '/quotes/new', setup: 'newQuote', covers: ['/quotes/new', '/quotes/:id/edit'], size: [1200, 1750], region: 'auto', marks: [
    { sel: '#qb-customer' }, { sel: 'button:has-text("+ New")' }, { sel: '#qb-subject' }, { sel: '#qb-quoteDate' }, { sel: '#qb-expiryDate' },
    { sel: '#qb-productionValue' }, { sel: '#qb-productionUnit' }, { sel: '#qb-deliveryMethod' },
    { sel: '.item-row input[aria-label=Item]', nth: 0 }, { sel: '.item-row input[aria-label=Description]', nth: 0 }, { sel: '.item-row input[aria-label=Quantity]', nth: 0 },
    { sel: '.item-row select[aria-label=Unit]', nth: 0 }, { sel: '.item-row input[aria-label="Unit price"]', nth: 0 }, { sel: '.line-total', nth: 0 },
    { sel: 'button[aria-label="Remove item"]', nth: 0 }, { sel: '.item-row .item-private', nth: 0 }, { sel: 'button:has-text("+ Add item")' },
  ] },
  { id: 'quote-bottom', route: '/quotes/new', setup: 'newQuote', covers: [], size: [1200, 1750], region: 'auto', marks: [
    { sel: '#qb-discountType' }, { sel: '#qb-discountValue' }, { sel: '#qb-notes' }, { sel: '#qb-terms' }, { sel: '.totals-host' },
    { sel: '.actions button:has-text("Save draft")' }, { sel: '.actions button:has-text("Preview PDF")' }, { sel: '.actions button:has-text("Download PDF")' }, { sel: '.actions button:has-text("Issue quote")' },
  ] },
  { id: 'draft-question', route: '/quotes/new', setup: 'draftQuestion', covers: [], size: [1200, 820], marks: [
    { sel: '.modal-body p' }, { sel: '.modal button:has-text("Carry on with")' }, { sel: '.modal button:has-text("Start a new quote")' },
  ] },
  { id: 'quote-detail', route: '/quotes/3', covers: ['/quotes/:id'], size: [1200, 820], marks: [
    { sel: 'h1' }, { sel: 'button:has-text("Mark accepted")' }, { sel: 'button:has-text("Mark rejected")' }, { sel: 'button:has-text("Mark expired")' },
    { sel: 'button:has-text("Preview PDF")' }, { sel: 'button:has-text("Download PDF")' }, { sel: 'table' },
  ] },
  { id: 'jobs', route: '/jobs', covers: ['/jobs'], size: [1200, 1500], marks: [
    { sel: '.board-col', nth: 0 }, { sel: '.board-col', nth: 1 }, { sel: '.board-col', nth: 2 },
    { sel: '.job-card h3', nth: 0 }, { sel: '.job-card .job-facts', nth: 0 }, { sel: '.job-price', nth: 0 }, { sel: '.job-card button:has-text("Start production")', nth: 0 },
    { sel: '.job-card .promise', nth: 0 }, { sel: '.job-card button:has-text("Preview invoice")', nth: 0 },
  ] },
  { id: 'invoices', route: '/invoices', covers: ['/invoices'], size: [1200, 700], marks: [
    { sel: 'input[aria-label="Search invoices"]' }, { sel: 'select[aria-label="Filter by status"]' }, { sel: 'thead' }, { sel: row(3) }, { sel: row(3, ' .badge') }, { sel: row(3, ' td.num:last-child') },
  ] },
  { id: 'invoice-detail', route: '/invoices/3', covers: ['/invoices/:id'], size: [1200, 820], marks: [
    { sel: 'h1' }, { sel: 'button:has-text("Record payment")' }, { sel: 'button:has-text("Mark overdue")' }, { sel: 'button:has-text("Cancel invoice")' },
    { sel: 'button:has-text("Preview PDF")' }, { sel: 'button:has-text("Download PDF")' }, { sel: 'table' },
  ] },
  { id: 'payment-dialog', route: '/invoices/3', setup: 'paymentDialog', covers: [], size: [1200, 820], marks: [
    { sel: '.modal' }, { sel: '.modal input[name=date]' }, { sel: '.modal input[name=amount]' }, { sel: '.modal select[name=method]' }, { sel: '.modal input[name=note]' },
    { sel: '.modal button:has-text("Save")' }, { sel: '.modal button:has-text("Cancel")' },
  ] },
  { id: 'customers', route: '/customers', covers: ['/customers'], size: [1200, 640], marks: [
    { sel: 'button:has-text("New customer")' }, { sel: 'input[aria-label="Search customers"]' }, { sel: 'label:has-text("Show inactive")' },
    { sel: row(2) }, { sel: 'button:has-text("Edit")', nth: 1 }, { sel: 'button:has-text("Deactivate")', nth: 1 },
  ] },
  { id: 'customer-dialog', route: '/customers', setup: 'customerDialog', covers: [], size: [1200, 1150], marks: [
    { sel: '.modal input[name=name]' }, { sel: '.modal input[name=companyName]' }, { sel: '.modal input[name=phone]' }, { sel: '.modal input[name=email]' },
    { sel: '.modal input[name=billingStreet]' }, { sel: '.modal textarea[name=billingAddress]' }, { sel: '.modal select[name=deliveryMethod]' },
    { sel: '.modal input[name=shippingStreet]' }, { sel: '.modal textarea[name=shippingAddress]' },
    { sel: '.modal button:has-text("Save")' }, { sel: '.modal button:has-text("Cancel")' },
  ] },
  { id: 'products', route: '/products', covers: ['/products'], size: [1200, 700], marks: [
    { sel: 'button:has-text("New product")' }, { sel: 'input[aria-label="Search products"]' }, { sel: 'label:has-text("Show inactive")' },
    { sel: 'thead' }, { sel: 'button:has-text("Materials")', nth: 0 }, { sel: 'button:has-text("Edit")', nth: 0 }, { sel: 'button:has-text("Deactivate")', nth: 0 },
  ] },
  { id: 'materials', route: '/materials', covers: ['/materials'], size: [1200, 600], marks: [
    { sel: 'button:has-text("New material")' }, { sel: 'input[aria-label="Search materials"]' }, { sel: 'th:has-text("Unit cost")' },
    { sel: 'button:has-text("Edit")', nth: 0 }, { sel: 'button:has-text("Deactivate")', nth: 0 },
  ] },
  { id: 'finance', route: '/finance', covers: ['/finance'], size: [1200, 600], marks: [
    { sel: '#fin-from' }, { sel: '#fin-to' }, { sel: '#fin-show' }, { sel: '.cards' },
  ] },
  { id: 'settings-top', route: '/settings', setup: 'settingsFilled', covers: ['/settings'], size: [1200, 3200], region: 'auto', marks: [
    { sel: 'input[name=businessName]' }, { sel: 'input[name=contactName]' }, { sel: 'input[name=phone]' }, { sel: 'input[name=email]' },
    { sel: 'input[name=salesPerson]' }, { sel: 'input[name=currencyCode]' },
    { sel: '[name=addressStreet]' }, { sel: '[name=addressSuburb]' }, { sel: '[name=addressCity]' }, { sel: '[name=addressProvince]' }, { sel: '[name=addressPostalCode]' },
    { sel: 'textarea[name=address]' }, { sel: 'textarea[name=collectionAddress]' },
  ] },
  { id: 'settings-banking', route: '/settings', setup: 'settingsFilled', covers: [], size: [1200, 3200], region: 'auto', marks: [
    { sel: '[name=bankAccountOwner]' }, { sel: '[name=bankName]' }, { sel: '[name=bankAccountNumber]' }, { sel: '[name=bankAccountType]' }, { sel: '[name=bankBranchCode]' },
    { sel: 'textarea[name=bankingDetails]' },
  ] },
  { id: 'settings-bottom', route: '/settings', covers: [], size: [1200, 3200], region: 'auto', marks: [
    { sel: 'textarea[name=defaultTerms]' }, { sel: 'textarea[name=defaultNotes]' }, { sel: 'textarea[name=defaultDepositText]' }, { sel: 'input[name=defaultExpiryDays]' },
    { sel: 'input[name=defaultPaymentTerms]' }, { sel: 'button:has-text("Choose logo")' }, { sel: '#update-toggle' }, { sel: 'button:has-text("Check now")' }, { sel: 'button:has-text("Save settings")' },
  ] },
  { id: 'production-units', route: '/settings', covers: [], size: [1200, 3200], region: 'auto', marks: [
    { sel: '.panel.units h2' }, { sel: '#unit-list' }, { sel: '#unit-list button:has-text("Rename")', nth: 0 }, { sel: '#unit-list button:has-text("Remove")', nth: 0 }, { sel: '#unit-new' }, { sel: '#unit-add' },
  ] },
  { id: 'sync-start', route: '/settings', covers: [], size: [1200, 3200], region: 'auto', marks: [
    { sel: '.panel.sync h2' }, { sel: '#sync-start' }, { sel: '#sync-code' }, { sel: '#sync-join' },
  ] },
  { id: 'sync-group', route: '/settings', setup: 'syncStarted', covers: [], size: [1200, 3200], region: 'auto', marks: [
    { sel: '#sync-toggle' }, { sel: '#sync-code-shown' }, { sel: '#sync-show-code' }, { sel: '#sync-letter' }, { sel: '#sync-help' }, { sel: '#sync-now' }, { sel: '#sync-leave' },
  ] },
  { id: 'diagnostics', route: '/settings', covers: [], size: [1200, 3200], region: 'auto', marks: [
    { sel: '.panel.diagnostics h2' }, { sel: '#diag-info' }, { sel: '#diag-export' }, { sel: 'button:has-text("Open log folder")' }, { sel: 'button:has-text("Clear log")' }, { sel: '#diag-level' }, { sel: '#diag-table' },
  ] },
  { id: 'help', route: '/help', covers: ['/help'], size: [1200, 760], marks: [
    { sel: '#help-guide-en' }, { sel: '#help-guide-af' }, { sel: '#help-diagnostics' }, { sel: '#help-version' },
  ] },
  { id: 'backup', route: '/backup', covers: ['/backup'], size: [1200, 720], marks: [
    { sel: 'button:has-text("Create backup")' }, { sel: 'button:has-text("Restore backup")' }, { sel: 'button:has-text("Open data folder")' },
  ] },
  { id: 'overdue', route: '/overdue', setup: 'overdueDemo', covers: ['/overdue', '/overdue/:id'], size: [1200, 340], marks: [
    { sel: 'a:has-text("Back to dashboard")' }, { sel: '#overdue-table thead' }, { sel: '#overdue-table tbody tr', nth: 0 }, { sel: '#overdue-table a:has-text("View quotes")', nth: 0 },
  ] },
  { id: 'whatsnew', route: '/dashboard', setup: 'whatsNew', covers: [], size: [1200, 820], marks: [
    { sel: '.modal h2' }, { sel: '.modal .whatsnew ul', nth: 0 }, { sel: '.modal button:has-text("Got it")' },
  ] },
];
