import { join } from 'node:path';

/**
 * The folder a downloaded quote or invoice is offered in: <exports>\Quotes\<customer> or <exports>\Invoices\<customer> (ticket #244).
 * @param exportsRoot the Exports folder, for example Documents\QuoteED\Exports
 * @param kind whether the document is a quote or an invoice
 * @param customerFolder the customer's folder name (already cleaned of characters Windows does not allow)
 * @returns the folder path
 */
export function exportFolder(exportsRoot: string, kind: 'QUOTE' | 'INVOICE', customerFolder: string): string {
  return join(exportsRoot, kind === 'QUOTE' ? 'Quotes' : 'Invoices', customerFolder);
}
