/** Everything a PDF prints, as plain strings. Renderers draw it; tests inspect it. */
export interface DocumentViewModel {
  kind: 'QUOTE' | 'INVOICE';
  title: string;                 // "QUOTE" | "INVOICE"
  fileName: string;              // Quote-QT-000001.pdf
  logoPath: string;
  sellerLines: string[];
  meta: [label: string, value: string][];
  billTo: string[];
  shipTo: string[] | null;
  /** Heading of the delivery block: "Ship To" (courier) or "Collection" (ticket #234). Missing = "Ship To". */
  shipLabel?: string;
  subject: string;
  highlight: { label: string; value: string; note?: string } | null;   // expected production time (quote)
  items: { no: string; text: string; detail: string; qty: string; rate: string; amount: string }[];
  totals: { label: string; value: string; strong?: boolean }[];
  sections: { heading: string; text: string }[];
}
