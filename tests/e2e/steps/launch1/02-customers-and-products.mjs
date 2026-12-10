// Creating a customer, a product and a material

export default async function (t) {
  const { win, shot, step } = t;

  await step('creates a customer', async () => {
    await win.click('nav a:has-text("Customers")');
    await win.click('button:has-text("New customer")');
    await win.fill('.modal input[name=name]', 'Thandi Nkosi');
    await win.fill('.modal input[name=companyName]', 'Nkosi Saddlery');
    await win.fill('.modal textarea[name=billingAddress]', '12 Tannery Rd\nPaarl');
    await win.click('.modal button:has-text("Save")');
    await win.waitForSelector('td:has-text("Thandi Nkosi")');
  });

  await step('creates a product and a material with a recipe', async () => {
    await win.click('nav a:has-text("Materials")');
    await win.click('button:has-text("New material")');
    await win.fill('.modal input[name=name]', 'Veg-tan hide');
    await win.fill('.modal input[name=currentUnitCost]', '85');
    await win.click('.modal button:has-text("Save")');
    await win.waitForSelector('td:has-text("Veg-tan hide")');
    await win.click('nav a:has-text("Products")');
    await win.click('button:has-text("New product")');
    await win.fill('.modal input[name=name]', 'Leather Belt');
    await win.fill('.modal input[name=defaultUnitPrice]', '450');
    await win.fill('.modal input[name=defaultProductionValue]', '14');
    await win.selectOption('.modal select[name=defaultProductionUnit]', 'days');
    await win.fill('.modal textarea[name=description]', 'Full-grain, hand stitched');
    await win.click('.modal button:has-text("Save")');
    await win.waitForSelector('td:has-text("Leather Belt")');
    await win.click('tr:has-text("Leather Belt") button:has-text("Materials")');
    await win.click('.modal button:has-text("Add material")');
    await win.selectOption('.modal .recipe-row select', { label: 'Veg-tan hide (unit)' });
    await win.click('.modal button:has-text("Save")');
    await win.waitForSelector('.toast-ok:has-text("Materials saved")');
    await shot(win, '02-products');
  });
}
