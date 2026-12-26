/** The most characters of the customer's name that go into a file or folder name, so the whole path stays well under Windows' limit. */
const MAX_NAME = 60;

/**
 * Windows device names: a folder with one of these names cannot be created (ticket #261). They are also refused with an extension ("Con.Smith")
 * and with spaces before the dot ("Con .Smith"). The list is CPython's ntpath.isreserved(), taken from Microsoft's "Naming Files, Paths, and
 * Namespaces": CON, PRN, AUX, NUL, CONIN$, CONOUT$, and COM and LPT with 1-9 or the superscripts ¹ ² ³ (ticket #322).
 */
const RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])( *(?:\..*)?)$/i;

/**
 * Cleans a customer name for use in a file or folder name: characters Windows does not allow are removed (so the name can never break
 * saving or point to another folder), spaces are tidied, the length is limited and trailing dots and spaces (also refused by Windows) are cut.
 * @param name the customer's name, or null/empty when there is none
 * @returns the cleaned name, or "" when nothing usable is left
 */
function clean(name: string | null | undefined): string {
  // eslint-disable-next-line no-control-regex
  const cut = (s: string): string => s.slice(0, MAX_NAME).replace(/[\uD800-\uDBFF]$/, '');   // never ends in half an emoji (a lone surrogate)
  return cut((name ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim()).trim().replace(/[. ]+$/, '');
}

/**
 * The folder a customer's downloaded documents go in (ticket #244).
 * @param customerName the customer's name, or null/empty when the document has no customer
 * @returns the name as written, cleaned (for example "Anandi Richter"), or "No customer"; a Windows device name gets an underscore right after the device part: "Con" becomes "Con_" and "Con.Smith" becomes "Con_.Smith" (#530)
 */
export function customerFolder(customerName: string | null | undefined): string {
  const name = clean(customerName) || 'No customer';
  return name.replace(RESERVED, '$1_$2');   // after the device name, so what follows the dot can never turn it back into the device
}

/**
 * The default file name of a downloaded quote: the customer name, dash-delimited, then the quote number (ticket #244).
 * @param customerName the customer's name, or null/empty when the quote has no customer
 * @param quoteNumber the quote number, for example "QT-000012"
 * @returns for example "Anandi-Richter-QT-000012.pdf", or "Quote-QT-000012.pdf" when there is no usable customer name
 */
export function quoteFileName(customerName: string | null | undefined, quoteNumber: string): string { return named(customerName, quoteNumber, 'Quote'); }

/**
 * The default file name of a downloaded invoice, built like a quote's (ticket #244).
 * @param customerName the customer's name, or null/empty when there is none
 * @param invoiceNumber the invoice number, for example "INV-000012"
 * @returns for example "Anandi-Richter-INV-000012.pdf", or "Invoice-INV-000012.pdf" when there is no usable customer name
 */
export function invoiceFileName(customerName: string | null | undefined, invoiceNumber: string): string { return named(customerName, invoiceNumber, 'Invoice'); }

/**
 * Joins the cleaned name (spaces as dashes) and the number, or uses the fallback prefix when there is no name.
 * @param customerName the customer's name, if any
 * @param number the document number
 * @param fallback "Quote" or "Invoice"
 * @returns the file name
 */
function named(customerName: string | null | undefined, number: string, fallback: string): string {
  const name = clean(customerName).replace(/ /g, '-');
  return name ? `${name}-${number}.pdf` : `${fallback}-${number}.pdf`;
}
