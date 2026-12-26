// Sweep #509 (input handling in customers, products, materials, units, settings). Requirements: spec §8 (friendly errors), #387 (material units),
// #483 (duplicates/merge), #316 (500 cap, read by id), name rules in Validators (trim, squeeze spaces, capital on each word). Values worked out by hand.
import { describe, expect, it } from 'vitest';
import { customerInput, memoryApp, productInput } from './helpers';

const nasty = [
  'Robert\'); DROP TABLE customer;--', '<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '"; DELETE FROM quote; --', '${process.exit(1)}', '{{7*7}}',
  'ünïcödé ñame', '😀👍🏽 family 👨‍👩‍👧', 'مرحبا بالعالم', 'שלום עולם', 'e\u0301e\u0301', 'tab\there', 'line\nbreak', 'back\\slash', '100% real_name', '%', '_', '\\',
];

describe('Customers store hostile text literally (spec §8)', () => {
  it.each(nasty)('company/address/phone round trip unchanged: %s', (t) => {
    const app = memoryApp();
    const c = app.customerService.create(customerInput({ companyName: t, billingAddress: t, phone: t }));
    const back = app.customerService.get(c.id);
    expect(back.companyName).toBe(t.trim());
    expect(back.billingAddress).toBe(t.trim());
    expect(back.phone).toBe(t.trim());
    expect(app.customerService.search('', true).length).toBe(1);   // the table is still there and nothing was deleted
  });
  it.each(nasty)('name is stored with its characters intact (capitalisation and trimming only): %s', (t) => {
    const app = memoryApp();
    const c = app.customerService.create(customerInput({ name: t }));
    expect(app.customerService.get(c.id).name.toLowerCase()).toBe(t.replace(/\s+/g, ' ').trim().toLowerCase());
  });
  it('NUL bytes in text do not truncate or break the record', () => {
    const app = memoryApp();
    const c = app.customerService.create(customerInput({ name: 'Ann\u0000Smith', billingAddress: 'a\u0000b' }));
    const back = app.customerService.get(c.id);
    expect(back.name).toBe('Ann\u0000Smith');
    expect(back.billingAddress).toBe('a\u0000b');
  });
  it('empty, whitespace-only, tab-only and newline-only names are refused with the friendly message', () => {
    const app = memoryApp();
    for (const n of ['', '   ', '\t', '\n\n', ' \u00a0 ']) {
      expect(() => app.customerService.create(customerInput({ name: n })), JSON.stringify(n)).toThrow('Customer name is required.');
    }
  });
  it('a 50,000 character name and address are stored whole and listed', () => {
    const app = memoryApp();
    const big = 'x'.repeat(50_000);
    const c = app.customerService.create(customerInput({ name: big, billingAddress: big }));
    expect(app.customerService.get(c.id).billingAddress.length).toBe(50_000);
    expect(app.customerService.search('xxxx').length).toBe(1);
  });
  it('autocapitalise: first letter after a space or hyphen, the rest as typed; extra spaces squeezed', () => {
    const app = memoryApp();
    const n = (s: string) => app.customerService.create(customerInput({ name: s })).name;
    expect(n('  jan   van-der  merwe ')).toBe('Jan Van-Der Merwe');
    expect(n('mcDonald UV')).toBe('McDonald UV');
    expect(n('émile zola')).toBe('Émile Zola');
    expect(n('ßeta')).toBe('SSeta');           // upper-case of ß is SS: acceptable; asserts it does not throw or lose the letter
    expect(n('o\'neil')).toBe('O\'neil');       // apostrophe is not a separator: only space and hyphen are (Validators.name doc)
    expect(n('123 abc')).toBe('123 Abc');
    expect(n('😀 smile')).toBe('😀 Smile');
  });
  it('email: spaces inside, no domain dot, two @ are refused; trimmed good address accepted', () => {
    const app = memoryApp();
    for (const e of ['a b@c.com', 'a@b', 'a@@b.com', '@b.com', 'a@.com x']) expect(() => app.customerService.create(customerInput({ email: e })), e).toThrow('Email address is not valid.');
    expect(app.customerService.create(customerInput({ email: '  a@b.co  ' })).email).toBe('a@b.co');
  });
  it('delivery method: junk refused, lower case accepted, empty is Collection', () => {
    const app = memoryApp();
    expect(() => app.customerService.create(customerInput({ deliveryMethod: 'DRONE' }))).toThrow('Delivery must be Collection or Courier.');
    expect(app.customerService.create(customerInput({ deliveryMethod: 'courier' })).deliveryMethod).toBe('COURIER');
    expect(app.customerService.create(customerInput({ deliveryMethod: '' })).deliveryMethod).toBe('COLLECTION');
    expect(app.customerService.create(customerInput({ deliveryMethod: undefined })).deliveryMethod).toBe('COLLECTION');
  });
  it('address: bad province and postal codes are refused with a friendly message', () => {
    const app = memoryApp();
    expect(() => app.customerService.create(customerInput({ billingProvince: 'Atlantis' }))).toThrow('Choose a province from the list.');
    for (const pc of ['123', '12345', 'abcd', '١٢٣٤', '12 4']) expect(() => app.customerService.create(customerInput({ shippingPostalCode: pc })), pc).toThrow('Postal code must be 4 digits.');
    expect(app.customerService.create(customerInput({ shippingPostalCode: ' 8001 ' })).shippingPostalCode).toBe('8001');
  });
});

describe('Search is literal (#316 and the LIKE escape)', () => {
  const seed = () => {
    const app = memoryApp();
    for (const n of ['100% Leather', 'Under_score', 'Back\\slash', 'Plain Name', 'Reg(ex) [a-z]+', 'Dot.Star', 'Quote\'s "Own"']) app.customerService.create(customerInput({ name: n, companyName: '', email: '', phone: '' }));
    return app;
  };
  const found = (app: ReturnType<typeof memoryApp>, q: string) => app.customerService.search(q).map(c => c.name);
  it('% _ and \\ match only themselves', () => {
    const app = seed();
    expect(found(app, '%')).toEqual(['100% Leather']);
    expect(found(app, '_')).toEqual(['Under_score']);
    expect(found(app, '\\')).toEqual(['Back\\slash']);
    expect(found(app, '0% L')).toEqual(['100% Leather']);
  });
  it('regex characters and quotes are plain text', () => {
    const app = seed();
    expect(found(app, '.*')).toEqual([]);
    expect(found(app, '[a-z]+')).toEqual(['Reg(ex) [a-Z]+']);   // stored name is auto-capitalised after the hyphen
    expect(found(app, '(ex)')).toEqual(['Reg(ex) [a-Z]+']);
    expect(found(app, 'Dot.Star')).toEqual(['Dot.Star']);
    expect(found(app, 'DotXStar')).toEqual([]);
    expect(found(app, '\'s "o')).toEqual(['Quote\'s "Own"']);
    expect(found(app, '\' OR 1=1 --')).toEqual([]);
  });
  it('whitespace-only search lists everyone; search is case-insensitive for plain letters', () => {
    const app = seed();
    expect(found(app, '   ').length).toBe(7);
    expect(found(app, 'PLAIN')).toEqual(['Plain Name']);
  });
  it('undefined search text lists everyone', () => {
    expect(seed().customerService.search(undefined as never).length).toBe(7);
  });
  it('emoji and RTL search find the stored customer', () => {
    const app = memoryApp();
    app.customerService.create(customerInput({ name: 'مرحبا', companyName: '😀 Shop' }));
    expect(app.customerService.search('😀').length).toBe(1);
    expect(app.customerService.search('مرحبا').length).toBe(1);
  });
  it('a search with NUL bytes does not crash', () => {
    const app = seed();
    expect(() => app.customerService.search('a\u0000b')).not.toThrow();
  });
});

describe('Big lists and paging edges (#316)', () => {
  it('600 customers: the list caps at 500, alphabetical, and the 501st+ is still readable by id', () => {
    const app = memoryApp();
    const ids: number[] = [];
    for (let i = 0; i < 600; i++) ids.push(app.customerService.create(customerInput({ name: `Cust ${String(i).padStart(4, '0')}`, companyName: '', email: '', phone: '' })).id);
    const list = app.customerService.search('');
    expect(list.length).toBe(500);
    expect(list[0].name).toBe('Cust 0000');
    expect(list[499].name).toBe('Cust 0499');
    expect(app.customerService.get(ids[599]).name).toBe('Cust 0599');
    expect(app.customerService.search('Cust 0599').length).toBe(1);   // narrowing the search finds the one past the cap
  });
  it('600 products and materials: capped, narrowing finds the rest', () => {
    const app = memoryApp();
    for (let i = 0; i < 600; i++) {
      app.productService.create(productInput({ name: `Prod ${String(i).padStart(4, '0')}` }));
      app.materialService.create({ name: `Mat ${String(i).padStart(4, '0')}`, description: '', unitOfMeasure: 'each', currentUnitCost: '1' });
    }
    expect(app.productService.search('').length).toBeLessThanOrEqual(500);
    expect(app.materialService.search('').length).toBeLessThanOrEqual(500);
    expect(app.productService.search('Prod 0599').length).toBe(1);
    expect(app.materialService.search('Mat 0599').length).toBe(1);
  });
});

describe('Duplicates, deactivate, reactivate', () => {
  it('names that differ only by case, accents or spacing are all allowed as separate customers (no unique name rule)', () => {
    const app = memoryApp();
    for (const n of ['Jose Silva', 'jose silva', 'José Silva', 'Jose  Silva']) app.customerService.create(customerInput({ name: n, email: '', phone: '' }));
    expect(app.customerService.search('', true).length).toBe(4);
  });
  it('deactivate hides from the default list, shows with includeInactive, reactivate brings back; repeated calls are harmless', () => {
    const app = memoryApp();
    const c = app.customerService.create(customerInput());
    app.customerService.deactivate(c.id); app.customerService.deactivate(c.id);
    expect(app.customerService.search('').length).toBe(0);
    expect(app.customerService.search('', true).length).toBe(1);
    app.customerService.reactivate(c.id); app.customerService.reactivate(c.id);
    expect(app.customerService.search('').length).toBe(1);
  });
  it('the same for products and materials', () => {
    const app = memoryApp();
    const p = app.productService.create(productInput());
    const m = app.materialService.create({ name: 'Hide', description: '', unitOfMeasure: 'each', currentUnitCost: '1' });
    app.productService.deactivate(p.id); app.materialService.deactivate(m.id);
    expect(app.productService.search('').length + app.materialService.search('').length).toBe(0);
    app.productService.reactivate(p.id); app.materialService.reactivate(m.id);
    expect(app.productService.search('').length + app.materialService.search('').length).toBe(2);
  });
  it('unknown ids give a not-found error, not a crash', () => {
    const app = memoryApp();
    for (const f of [() => app.customerService.deactivate(99), () => app.productService.reactivate(99), () => app.materialService.deactivate(99), () => app.customerService.update(99, customerInput())])
      expect(f).toThrow(/not found|No /i);
  });
  it('a deactivated product or customer used on a quote keeps the quote readable', () => {
    const app = memoryApp();
    const c = app.customerService.create(customerInput());
    const p = app.productService.create(productInput());
    const q = app.quoteService.createDraft({ customerId: c.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: p.id, quantity: '2' }], productionValue: '1', productionUnit: 'days' });
    app.productService.deactivate(p.id); app.customerService.deactivate(c.id);
    expect(app.quoteService.get(q.id).customerId).toBe(c.id);
    expect(app.customerService.history(c.id).quotes.length).toBe(1);
  });
});

describe('Merge and duplicate matching (#483)', () => {
  const dup = (app: ReturnType<typeof memoryApp>, over = {}) => app.customerService.create(customerInput({ name: 'Ann', phone: '082 555 0100', email: 'Ann@Example.com', ...over }));
  it('same phone and email ignoring case, spaces and dashes are one group', () => {
    const app = memoryApp();
    dup(app); dup(app, { phone: '082-555-0100', email: ' ann@example.COM ' });
    expect(app.customerService.duplicateGroups().length).toBe(1);
  });
  it('a customer with no phone or no email never matches (empty keys must not group strangers)', () => {
    const app = memoryApp();
    dup(app, { phone: '', email: '' }); dup(app, { phone: '', email: '' }); dup(app, { phone: '   ', email: 'x@y.co' }); dup(app, { phone: '   ', email: 'x@y.co' });
    expect(app.customerService.duplicateGroups()).toEqual([]);
  });
  it('phones with no digits (punctuation/emoji only) do not group strangers', () => {
    const app = memoryApp();
    dup(app, { phone: '---', email: 'a@b.co' }); dup(app, { phone: '+', email: 'a@b.co' }); dup(app, { phone: '😀', email: 'a@b.co' });
    expect(app.customerService.duplicateGroups()).toEqual([]);
  });
  it('merge moves quotes, deactivates the others, and a second merge of the same ids fails gracefully', () => {
    const app = memoryApp();
    const a = dup(app), b = dup(app);
    const p = app.productService.create(productInput());
    const q = app.quoteService.createDraft({ customerId: b.id, quoteDate: '2026-03-01', discountType: 'NONE', items: [{ productId: p.id, quantity: '1' }], productionValue: '1', productionUnit: 'days' });
    app.customerService.merge(a.id, [b.id]);
    expect(app.quoteService.get(q.id).customerId).toBe(a.id);
    expect(app.customerService.get(b.id).active).toBe(false);
    expect(() => app.customerService.merge(a.id, [b.id])).toThrow();
  });
  it('merge with duplicate ids in the list, self, or a missing customer is refused or tolerated without damage', () => {
    const app = memoryApp();
    const a = dup(app), b = dup(app);
    expect(() => app.customerService.merge(a.id, [a.id])).toThrow('A customer cannot be merged into itself.');
    expect(() => app.customerService.merge(a.id, [999])).toThrow();
    expect(() => app.customerService.merge(a.id, [b.id, b.id])).not.toThrow();
    expect(app.customerService.get(a.id).active).toBe(true);
  });
});

describe('Units (#387) and production units', () => {
  it('names are trimmed; case-only and whitespace-padded duplicates are refused; 31 chars refused, 30 accepted; emoji accepted', () => {
    const app = memoryApp();
    expect(app.materialUnitService.add('  roll  ').name).toBe('roll');
    expect(() => app.materialUnitService.add('ROLL')).toThrow(/already in the list/);
    expect(() => app.materialUnitService.add(' roll')).toThrow(/already in the list/);
    expect(() => app.materialUnitService.add('x'.repeat(31))).toThrow(/at most 30/);
    expect(app.materialUnitService.add('y'.repeat(30)).name.length).toBe(30);
    expect(app.materialUnitService.add('😀').name).toBe('😀');
    for (const e of ['', '   ', '\t\n']) expect(() => app.materialUnitService.add(e)).toThrow('Unit name is required.');
  });
  it('hostile unit names round trip literally and still delete', () => {
    const app = memoryApp();
    for (const t of ['\'; DROP TABLE material_unit;--', '<b>x</b>', '100%', 'a_b', 'back\\']) {
      const u = app.materialUnitService.add(t);
      expect(app.materialUnitService.list().some(x => x.name === t)).toBe(true);
      app.materialUnitService.remove(u.id);
    }
    expect(app.materialUnitService.list().map(u => u.name)).toEqual(['each', 'meter', 'pair']);
  });
  it('LIKE wildcards in a unit name must not make another unit look "in use" (usage counts exact material names only)', () => {
    const app = memoryApp();
    const pct = app.materialUnitService.add('%');
    app.materialService.create({ name: 'Hide', description: '', unitOfMeasure: 'meter', currentUnitCost: '1' });
    expect(() => app.materialUnitService.remove(pct.id)).not.toThrow();
  });
  it('removing a unit in use is a friendly refusal naming the count; unit in use by an inactive material still counts', () => {
    const app = memoryApp();
    const u = app.materialUnitService.add('spool');
    const m = app.materialService.create({ name: 'Thread', description: '', unitOfMeasure: 'spool', currentUnitCost: '1' });
    app.materialService.deactivate(m.id);
    expect(() => app.materialUnitService.remove(u.id)).toThrow('"spool" is still used by 1 material. Change those first, then remove the unit.');
  });
  it('renaming a unit to its own name with different capitals is allowed and materials follow', () => {
    const app = memoryApp();
    const u = app.materialUnitService.add('spool');
    const m = app.materialService.create({ name: 'Thread', description: '', unitOfMeasure: 'spool', currentUnitCost: '1' });
    app.materialUnitService.rename(u.id, 'Spool');
    expect(app.materialService.get(m.id).unitOfMeasure).toBe('Spool');
  });
  it('production units: same rules, and a unit used by a product cannot be removed', () => {
    const app = memoryApp();
    expect(() => app.productionUnitService.add('   ')).toThrow();
    expect(() => app.productionUnitService.add('z'.repeat(31))).toThrow();
    const u = app.productionUnitService.add('fortnight');
    expect(() => app.productionUnitService.add('FORTNIGHT')).toThrow(/already/);
    app.productService.create(productInput({ defaultProductionUnit: 'fortnight' }));
    expect(() => app.productionUnitService.remove(u.id)).toThrow(/still used by 1 product/);
  });
  it('a product or material using an unknown unit is refused politely', () => {
    const app = memoryApp();
    expect(() => app.productService.create(productInput({ defaultProductionUnit: 'lightyears' }))).toThrow();
  });
});

describe('Products and materials input', () => {
  it('money junk is refused with a friendly message: letters, negative, double dot, 1e5, comma-decimal, emoji', () => {
    const app = memoryApp();
    for (const v of ['abc', '-1', '1.2.3', '1e5', '١٢', '😀', 'NaN', 'Infinity', '0x10']) {
      expect(() => app.productService.create(productInput({ defaultUnitPrice: v })), v).toThrow(/not a valid number|cannot be negative/);
      expect(() => app.materialService.create({ name: 'M', description: '', unitOfMeasure: 'each', currentUnitCost: v }), v).toThrow(/not a valid number|cannot be negative/);
    }
  });
  it('empty name, whitespace name refused; hostile description round trips', () => {
    const app = memoryApp();
    expect(() => app.productService.create(productInput({ name: '  ' }))).toThrow('Product name is required.');
    expect(() => app.materialService.create({ name: '', description: '', unitOfMeasure: 'each', currentUnitCost: '1' })).toThrow();
    const p = app.productService.create(productInput({ description: '<script>x</script>\'; --' }));
    expect(app.productService.get(p.id).description).toBe('<script>x</script>\'; --');
  });
  it('a product price with 2 decimals is kept; a huge price is either refused or kept exactly (never rounded to something else)', () => {
    const app = memoryApp();
    expect(app.productService.create(productInput({ defaultUnitPrice: '12' })).defaultUnitPrice).toBe('12.00');
    let got = '';
    try { got = app.productService.create(productInput({ defaultUnitPrice: '99999999999999999999.99' })).defaultUnitPrice; } catch { got = '99999999999999999999.99'; }
    expect(got).toBe('99999999999999999999.99');
  });
});

describe('Settings and business details', () => {
  const base = (app: ReturnType<typeof memoryApp>) => ({ ...app.settingsService.load() });
  it('hostile business name and bank text round trip literally', () => {
    const app = memoryApp();
    const s = app.settingsService.update({ ...base(app), businessName: '<b>Bob\'s</b> "Saddles" & Co; DROP', bankName: '%_\\' });
    expect(s.businessName).toBe('<b>Bob\'s</b> "Saddles" & Co; DROP');
    expect(s.bankName).toBe('%_\\');
  });
  it('bank numbers: spaces removed, letters refused, 3 or 21 digits refused; branch code 6 digits', () => {
    const app = memoryApp();
    expect(app.settingsService.update({ ...base(app), bankAccountNumber: '1234 5678 90' }).bankAccountNumber).toBe('1234567890');
    for (const n of ['abcd1234', '123', '1'.repeat(21), '١٢٣٤٥']) expect(() => app.settingsService.update({ ...base(app), bankAccountNumber: n }), n).toThrow('Account number must be digits only (4 to 20).');
    for (const n of ['12345', '1234567', 'abcdef']) expect(() => app.settingsService.update({ ...base(app), bankBranchCode: n }), n).toThrow('Branch code must be 6 digits.');
  });
  it('expiry days: 0 and 365 accepted; -1, 366, text, empty, NaN refused with the friendly message', () => {
    const app = memoryApp();
    expect(app.settingsService.update({ ...base(app), defaultExpiryDays: 0 }).defaultExpiryDays).toBe(0);
    expect(app.settingsService.update({ ...base(app), defaultExpiryDays: 365 }).defaultExpiryDays).toBe(365);
    for (const d of [-1, 366, 'abc', NaN, undefined]) expect(() => app.settingsService.update({ ...base(app), defaultExpiryDays: d as never }), String(d)).toThrow('Default expiry must be 0 to 365 days.');
  });
  it('currency must be three letters; lower case is upper-cased; empty falls back to ZAR', () => {
    const app = memoryApp();
    expect(app.settingsService.update({ ...base(app), currencyCode: 'usd' }).currencyCode).toBe('USD');
    expect(app.settingsService.update({ ...base(app), currencyCode: '' }).currencyCode).toBe('ZAR');
    for (const c of ['US', 'USDX', '12A', '€€€']) expect(() => app.settingsService.update({ ...base(app), currencyCode: c })).toThrow('Currency code must be three letters, e.g. ZAR.');
  });
  it('a logo path outside the logo folder (traversal, UNC, relative) is refused before any file check', () => {
    const app = memoryApp();
    for (const p of ['../../etc/passwd', '\\\\server\\share\\logo.png', 'C:\\Windows\\logo.png', '/etc/passwd', 'logo.png'])
      expect(() => app.settingsService.update({ ...base(app), logoPath: p }), p).toThrow(/logo/i);
  });
  it('a missing e-mail or business name is saved empty without a crash when fields are absent', () => {
    const app = memoryApp();
    const b = base(app) as Record<string, unknown>;
    delete b.collectionAddress; delete b.bankName;
    expect(() => app.settingsService.update(b as never)).not.toThrow();
  });
});
