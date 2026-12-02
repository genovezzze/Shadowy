# Handoff: "Kases pārskati → Jumis" tool

For the next AI agent working on this tool. UI text is **Latvian only**, no em/en dashes in UI copy
(plain "-"). Client details (company, registers, addresses, report figures) must **never** go into
this repo: they live in server settings (`KASES_TOOL_PRESET`) or in local files on the owner's PC.

## What it does
A bookkeeper reads a client's daily cash register reports (Z/X "pārskati"), the tool checks them and
builds ONE Jumis import XML (`tjResponse Name="FinancialDoc"`, Jumis `TJ5.5.101`, cash receipt
orders). Checks: net + VAT = gross, cash + card = gross + deposit − refunds, GT continuity per
register (gaps are reported, never auto-filled), rows read from photos need "Pareizi".

## Files
- `tools/kases-jumis/` (single source):
  - `kases.src.html` – page, table, checks, Jumis XML (`window.__kases` API). Generic defaults;
    the firm's settings come from `window.KASES_PRESET` (`{ s: {...}, regs: [{name, acc, post, rep,
    hint, layout}] }`; `layout` is the tape type for offline reading: `"fam"` or `"classic"`).
  - `ocr.js` – photo/PDF reading: AI mode (through Shadowy) and offline Tesseract mode.
  - `build.mjs` – `node tools/kases-jumis/build.mjs` → `src/app/riki/kases/tool-html.generated.ts`
    (**rebuild after every change**); `--offline <vendor dir> <out.html> [preset.json]` → single
    offline HTML (vendor = tesseract.min.js, worker.min.js, tesseract-core-simd-lstm.wasm.js,
    lav.traineddata; not in git; build patches a tesseract.js 5.1.1 `{code,data}` init bug).
  - `pdfjs/` – pdf.js 3.11.174 (scanned PDFs → page images in the browser), `fonts/` Poppins.
- `src/app/riki/kases/route.ts` – serves the tool; injects `KASES_TOOL_PRESET`.
- `src/app/api/tools/kases/recognize/route.ts` – POST {image dataURL, registers[]} → Azure OpenAI
  Responses API, `store:false`, strict JSON schema, 150 requests / 15 min / user.
- `src/lib/receipt-recognition.ts` – Azure-only target (no OpenAI fallback: data stays in the EU),
  schema, Latvian prompt. `src/lib/tool-access.ts` – `KASES_TOOL_EMAILS` allow-list + preset script.
- Access: menu item (employee sidebar), page and API only for e-mails in `KASES_TOOL_EMAILS`
  (empty = nobody; others get 404 / 403).
- Tests: `src/lib/receipt-recognition.test.ts`, `src/lib/kases-jumis.test.ts` (runs the tool in a VM
  with fake readings), `src/lib/tool-access.test.ts`. Made-up numbers only.

## Env (Vercel and `.env.local`)
`AI_PROVIDER=azure`, `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY`,
`AZURE_OPENAI_PARSE_DEPLOYMENT` (vision-capable; optional `AZURE_OPENAI_VISION_DEPLOYMENT`),
`KASES_TOOL_EMAILS`, `KASES_TOOL_PRESET` (JSON). Local dev:
`AI_PROVIDER=azure KASES_TOOL_EMAILS=<test user> npx next dev -p 3100`.

## AI reading design
- The service shrinks a whole photo to ~768 px short side, so the user draws one frame per tape;
  each tape is read **twice**. The model also returns `opened` (shift start), `drawer` (cash in the
  drawer, only the "SK. NAUDA EUR" line), `cash_in` (change put in), `cash_out` (taken out),
  `voided` ("ANULĒTS", never a refund). Register hints from the preset are sent with the names.
- `ocr.js` `resolveAi()` drops a refund equal to `voided`, takes cash = drawer − cash_in + cash_out,
  then searches cash × card × gross ∈ {gross, gross−deposit, net+vat, net+vat−deposit} × refunds ∈
  {read, 0} for cash + card = gross + deposit − refunds; net = gross − VAT when VAT ≈ 21% (0.15 € +
  0.02%). Every change is noted on the row.
- `pickPair()`: readings agree → keep; differ → keep the one confirmed by the receipt's sums; if
  neither is, disputed amounts stay empty ("ievadi pēc foto").
- Measured on 14 real tapes of two register types (kept off-repo): 14/14 correct. An earlier
  "blank on any difference" variant got 7/14 and is not to be restored.

## Open items
- Jumis import of the generated XML not yet tested in a training base; DocTypeAbbreviation /
  DocGroup should be learned from a real export ("Iemācīties no Jumis eksporta").
- Which date Jumis wants (shift start vs print). Print date is the default, "↔" swaps.
- Offline mode reads binder photos poorly; scans are fine.
