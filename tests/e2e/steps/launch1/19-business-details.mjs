// Business settings (#238, owner request): separate address fields (street, suburb, city, province, postal code) and banking fields
// (account owner, bank name, account number, account type, branch code). Bad values are refused; good ones are saved.
import assert from 'node:assert/strict';

export default async function (t) {
  const { win, step } = t;
  const load = async () => { const r = await win.evaluate(() => window.lq.call('SettingsService', 'load')); assert.ok(r.ok, JSON.stringify(r)); return r.value; };

  await step('the address and banking fields save, and a bad postal code is refused (#238)', async () => {
    await win.click('nav a:has-text("Business settings")');
    await win.waitForSelector('input[name=addressStreet]');
    const provinces = await win.$$eval('select[name=addressProvince] option', os => os.map(o => o.value).filter(Boolean));
    assert.equal(provinces.length, 9); assert.ok(provinces.includes('Limpopo'));
    await win.fill('input[name=addressStreet]', '207 Marshall Street'); await win.fill('input[name=addressSuburb]', 'Bendor'); await win.fill('input[name=addressCity]', 'Polokwane');
    await win.selectOption('select[name=addressProvince]', 'Limpopo'); await win.fill('input[name=addressPostalCode]', '06');
    await win.fill('input[name=bankAccountOwner]', 'Mrs E Example'); await win.fill('input[name=bankName]', 'Example Bank');
    await win.fill('input[name=bankAccountNumber]', '1234567890'); await win.selectOption('select[name=bankAccountType]', 'Savings'); await win.fill('input[name=bankBranchCode]', '123456');
    await win.click('button:has-text("Save settings")');
    await win.waitForSelector('.toast-err:has-text("Postal code")');
    assert.equal((await load()).addressPostalCode, '', 'nothing was saved with a bad postal code');
    await win.fill('input[name=addressPostalCode]', '0699');
    await win.click('button:has-text("Save settings")');
    await win.waitForSelector('.toast-ok:has-text("Settings saved")');
    const s = await load();
    assert.deepEqual([s.addressStreet, s.addressSuburb, s.addressCity, s.addressProvince, s.addressPostalCode], ['207 Marshall Street', 'Bendor', 'Polokwane', 'Limpopo', '0699']);
    assert.deepEqual([s.bankAccountOwner, s.bankName, s.bankAccountNumber, s.bankAccountType, s.bankBranchCode], ['Mrs E Example', 'Example Bank', '1234567890', 'Savings', '123456']);
  });
}
