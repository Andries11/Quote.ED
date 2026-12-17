/** The most characters of the customer's name that go into a file name, so the whole path stays well under Windows' limit. */
const MAX_NAME = 60;

/**
 * The default file name of a downloaded quote: the customer name and the quote number (ticket #244).
 * Characters Windows does not allow in a file name are removed, so the name can never break saving or point to another folder.
 * @param customerName the customer's name, or null/empty when the quote has no customer
 * @param quoteNumber the quote number, for example "QT-000012"
 * @returns for example "Thandi Nkosi - QT-000012.pdf", or "Quote-QT-000012.pdf" when there is no usable customer name
 */
export function quoteFileName(customerName: string | null | undefined, quoteNumber: string): string {
  // eslint-disable-next-line no-control-regex
  const name = (customerName ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME).trim().replace(/[. ]+$/, '');
  return name ? `${name} - ${quoteNumber}.pdf` : `Quote-${quoteNumber}.pdf`;
}
