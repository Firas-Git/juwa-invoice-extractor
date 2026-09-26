# Pipeline OCR

## API locale

`npm run dev` à la racine lance l’API sur `127.0.0.1:3001` et React avec son proxy
sur `127.0.0.1:5173`. Redémarrer la commande après modification du backend.
`POST /api/invoices/process` reçoit de 1 à 5 champs multipart `files`, chacun un
PDF non vide de 5 Mio maximum avec MIME application/pdf et signature PDF.
La réponse `{ results: InvoiceProcessingResult[] }` contient un résultat validé
par fichier, dans l’ordre reçu. Les noms identiques sont acceptés sans collision
sur disque. Le dossier temporaire est nettoyé après le traitement, même en échec.

Le serveur et le traitement de dossier réutilisent `batch/process-file.ts`.
Les dépendances Mistral sont injectées dans les tests HTTP ; aucun appel réel
n’est nécessaire. Le serveur traite une seule requête à la fois (429 sinon),
refuse les origines étrangères et n’est pas destiné à une exposition publique.

## Folder pipeline

From the repository root, run `npm run pipeline -- factures` to process the
folder into `results/invoices.json` (ignored by Git). This is a live API command;
unit tests inject fake services and never call Mistral.

The flow is PDF → OCR markdown → structured extraction → shared Zod validation
→ missing/unreadable-field warnings → deterministic accounting checks → result.
Import `processInvoiceFolder` from `src/batch/index.ts` (compiled as
`dist/batch/index.js`) to supply a custom output path and optional dependencies.

Regular PDF files are discovered case-insensitively in the selected folder only,
sorted by filename using JavaScript's deterministic code-unit order, and processed
sequentially. One failed invoice does not stop the batch. The complete result
array is validated before formatted UTF-8 JSON is written; a prior JSON output is
replaced. Empty folders produce an empty array. Output directories are created.

- `success`: valid extracted data with no warnings.
- `needs_review`: valid extracted data with at least one missing-field or
  accounting warning; displayed values are preserved.
- `failed`: null extracted data and a safe processing error retaining the source.

Retryable typed OCR and extraction errors get at most three attempts per stage,
with delays of 500 ms and 1000 ms. Non-retryable errors are attempted once; there
is no delay after the final failure. Retrying OCR repeats that entire service,
including upload. Retrying extraction does not repeat successful OCR. SDK-level
retries remain disabled. Tests inject delays so they never wait.

The CLI prints per-file progress, counts by status, and the output path. It exits
zero after a completed batch even if invoices failed; invalid source directories
or output-write failures exit nonzero. No recursive discovery, parallelism,
checkpoint/resume, or atomic output replacement is implemented.

Set `MISTRAL_API_KEY` in the ignored repository-root `.env` file, then run from
the repository root:

```sh
npm run ocr -- factures/facture_1_meca_precision.pdf
```

This builds the pipeline, validates the PDF extension and header, uploads it with
purpose `ocr`, obtains a signed URL, and calls `mistral-ocr-latest`. SDK retries
are disabled. No invoice extraction or accounting mapping runs in this command.

Output: `results/ocr/<source-basename>.ocr.json` (ignored by Git). A subsequent
run for the same basename replaces that JSON result, never the input PDF.
The output contains the original filename, returned model, ordered page indexes
and markdown, combined markdown with page separators, and the completion time.
Blank OCR pages remain blank. Invalid or missing page indexes are rejected.

Configuration resolves `.env` relative to this package's module location, not the
working directory. An existing process environment variable takes precedence.
Errors expose only a safe French message, typed code, retryability, and HTTP
status when available. API response bodies and credentials are never logged.

Unit tests inject a fake client and use temporary local files; they make no
Mistral calls. The API adapter follows the installed SDK types and the official
[OCR documentation](https://docs.mistral.ai/studio/document-processing/basic_ocr).

## Structured invoice extraction

Import `extractInvoiceFromMarkdown` from `src/extraction/index.ts` (or the compiled
`dist/extraction/index.js`) and pass OCR markdown and its source filename. This
service does not call OCR or perform accounting calculations.

OCR reads the document visually. The LLM maps OCR text to structured fields.
Zod validates the external response. Deterministic TypeScript rules check
accounting consistency afterward, through the separate accounting validator.

`MISTRAL_LLM_MODEL` defaults to `mistral-small-latest` when absent or blank. It is
configurable to allow a pinned model or a different cost/quality tradeoff without
changing code. The adapter uses SDK v2 `chat.complete`, `responseFormat.type:
'json_schema'`, and `jsonSchema: { name, strict: true, schemaDefinition }`, following
the [official structured-output documentation](https://docs.mistral.ai/studio/conversations/structured-output/custom).
The model-facing schema requires nullable evidence on every field; the final
shared Zod schema also accepts omitted evidence and remains authoritative for
calendar dates, trimming, and domain validation. SDK retries are disabled.

The service parses JSON into `unknown`, validates it with `extractedInvoiceSchema`,
and returns only validated data. Errors expose safe French messages and schema
issue paths, never full response bodies. The filename and OCR are JSON-encoded
inside an explicitly untrusted user payload, separate from stable system rules.

Limitations: schema validity cannot prove factual accuracy, completeness, correct
supplier identification, or that evidence supports a value. Prompt instructions
reduce invention and prompt injection but cannot guarantee their absence. Only
string completion content is accepted; missing/non-string content fails safely.
Long documents are not chunked. No live API validation was performed for this
stage, so model-specific JSON Schema compatibility remains to be confirmed.
