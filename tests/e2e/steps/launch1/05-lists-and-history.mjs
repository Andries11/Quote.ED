// Quote list, invoice list and customer history

export default async function (t) {
  const { win, step } = t;

  await step('quote list searches and shows the quote as INVOICED', async () => {
    await win.click('nav a:has-text("Quotes")');
    await win.fill('input[type=search]', 'nkosi');
    await win.waitForSelector('tr:has-text("QT-000001"):has-text("Invoiced")');
    await win.fill('input[type=search]', 'zzz-no-match');
    await win.waitForSelector('td:has-text("No quotes found")');
  });

  await step('invoice list finds the invoice by source quote number', async () => {
    await win.click('nav a:has-text("Invoices")');
    await win.fill('input[type=search]', 'QT-000001');
    await win.waitForSelector('tr:has-text("INV-000001")');
  });

  await step('customer history lists the quote and invoice', async () => {
    await win.click('nav a:has-text("Customers")');
    await win.click('tr:has-text("Thandi Nkosi") button:has-text("Edit")');
    await win.waitForSelector('.history a:has-text("QT-000001")');
    await win.waitForSelector('.history a:has-text("INV-000001")');
    await win.click('.modal button:has-text("Cancel")');
  });
}
