# Pipeline OCR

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
