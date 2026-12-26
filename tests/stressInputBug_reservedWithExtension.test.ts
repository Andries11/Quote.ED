// Sweep #509 BUG (Windows-only effect; the rule is checked here as text): exportNames.test.ts F8/F9 cite Microsoft's "Naming Files, Paths, and Namespaces":
// a device name followed by an extension (NUL.txt, Con.Smith) is the device, whatever follows the dot. src/pdf/fileName.ts customerFolder() appends "_" at the END
// ("Con.Smith_"), which still starts with "Con." so it is still a device name on Windows (CPython ntpath.isreserved("Con.Smith_") is True). The "_" must go after the
// device name ("Con_.Smith"). NOTE: this contradicts the pinned expectation in tests/exportNames.test.ts F8 ("Con.Smith" -> "Con.Smith_"), which needs the owner's OK to change.
// UNTESTED on real Windows (this machine is Linux): the reasoning is from Microsoft's documented rule.
import { describe, expect, it } from 'vitest';
import { customerFolder } from '../src/pdf/fileName';

/** CPython ntpath.isreserved, as the source file cites: the part before the first dot (spaces before the dot ignored) is a device name. */
const isDevice = (name: string) => /^(con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³]) *(\..*)?$/i.test(name);

describe('a folder name must not still be a Windows device name after the clean-up (F8)', () => {
  it.each(['Con.Smith', 'nul.txt', 'COM1.backup', 'Aux .Trading', 'LPT2.x'])('%s', (n) => {
    expect(isDevice(customerFolder(n)), customerFolder(n)).toBe(false);
  });
});
