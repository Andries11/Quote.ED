# User guide (English and Afrikaans)

- `QuoteED-UserGuide-EN.pdf` and `QuoteED-UserGuide-AF.pdf`: one guide page per screen of the app, with numbered marks on a picture of the real screen and an explanation of every mark, like a gadget manual. Both files have the same pages. The pictures show made-up demo data (`npm run seed:demo`), not real customers.
- The app itself is English only, so the Afrikaans guide keeps the on-screen button names in English (in quotes) and explains them in Afrikaans.
- **Proof-read the Afrikaans before it goes to customers.** It was written by the assistant, not a native speaker.

## Rebuilding it (when a screen changes)
```
npm run build
npm run guide            # on Linux without a screen: xvfb-run -s "-screen 0 1400x2000x24" npm run guide
```
`scripts/guide/capture.mjs` drives the real app with the demo data and draws the numbered marks; `scripts/guide/build-pdf.mjs` builds the PDFs.

| File | What it holds |
|---|---|
| `scripts/guide/figures.mjs` | which screens, and WHICH ELEMENTS get a number (in order) |
| `scripts/guide/text.en.mjs`, `text.af.mjs` | the explanation of every mark, in each language, same order |
| `scripts/guide/capture.mjs` | takes the pictures (generated into `docs/user-guide/img/`, not committed) |
| `scripts/guide/build-pdf.mjs` | lays out the PDFs |

**Size budget:** each PDF must stay at most 2.5 MB (`tests/helpGuides.test.ts` H4). If the pictures come out too big (full-colour screenshots made the PDFs 2.6 MB on 26 Dec 2026), reduce them to 256 colours before building, with ImageMagick: `for f in docs/user-guide/img/*.png; do convert $f -colors 256 -dither None PNG8:$f; done; node scripts/guide/build-pdf.mjs`. The text stays sharp and the PDFs are about 1.1 MB.

To document a new screen: add it to `figures.mjs`, add its text to BOTH text files, run `npm run guide`. `tests/userGuide.test.ts` fails if a route has no guide page or a mark has no text in both languages.
