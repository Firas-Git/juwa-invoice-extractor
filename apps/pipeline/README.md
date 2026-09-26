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
