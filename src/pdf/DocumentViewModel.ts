/** Everything a PDF prints, as plain strings. Renderers draw it; tests inspect it. */
export interface DocumentViewModel {
  kind: 'QUOTE' | 'INVOICE';
  title: string;                 // "QUOTE" | "INVOICE"
  fileName: string;              // Thandi Nkosi - QT-000001.pdf (quotes, #244) or Invoice-INV-000001.pdf
  logoPath: string;
  sellerLines: string[];
  meta: [label: string, value: string][];
  billTo: string[];
  shipTo: string[] | null;
  subject: string;
  highlight: { label: string; value: string } | null;   // expected production time (quote)
  items: { no: string; text: string; detail: string; qty: string; rate: string; amount: string }[];
  totals: { label: string; value: string; strong?: boolean }[];
  sections: { heading: string; text: string }[];
}
