import {
  extractedInvoiceSchema,
  invoiceProcessingResultSchema,
  type ExtractedInvoice,
  type InvoiceProcessingResult,
  type Warning,
} from '@juwa/shared';
import { ocrPdf, type OcrDocument } from '../ocr/ocr-service.js';
import {
  extractInvoiceFromMarkdown,
  ExtractionError,
} from '../extraction/index.js';
import { validateAccountingConsistency } from '../validation/accounting-validation.js';
import { buildFieldWarnings } from './field-warnings.js';
import { mapProcessingError } from './processing-error.js';
import { withRetry, delay, type Delay } from './retry.js';

export interface PipelineDependencies {
  ocr: (filePath: string) => Promise<OcrDocument>;
  extract: (
    markdown: string,
    sourceFileName: string,
  ) => Promise<ExtractedInvoice>;
  validateAccounting: (invoice: ExtractedInvoice) => Warning[];
  now: () => Date;
  delay: Delay;
  onProgress?: (index: number, total: number, fileName: string) => void;
}

export async function processInvoiceFile(
  filePath: string,
  fileName: string,
  dependencies: Partial<PipelineDependencies> = {},
): Promise<InvoiceProcessingResult> {
  const deps = {
    ocr: ocrPdf,
    extract: extractInvoiceFromMarkdown,
    validateAccounting: validateAccountingConsistency,
    now: () => new Date(),
    delay,
    ...dependencies,
  };
  let result: InvoiceProcessingResult;
  try {
    const ocr = await withRetry(() => deps.ocr(filePath), deps.delay);
    const extracted = await withRetry(
      () => deps.extract(ocr.combinedMarkdown, fileName),
      deps.delay,
    );
    const validated = extractedInvoiceSchema.safeParse(extracted);
    if (!validated.success)
      throw new ExtractionError(
        'LLM_SCHEMA_VALIDATION_FAILED',
        'Les données extraites ne respectent pas le schéma de facture.',
        false,
      );
    const warnings = [
      ...buildFieldWarnings(validated.data),
      ...deps.validateAccounting(validated.data),
    ];
    const unique = warnings.filter(
      (warning, i) =>
        warnings.findIndex(
          (other) =>
            other.code === warning.code &&
            other.fieldPath === warning.fieldPath,
        ) === i,
    );
    // Validate per invoice as well, so a malformed dependency result cannot
    // prevent the remaining PDFs from being processed.
    result = invoiceProcessingResultSchema.parse({
      source: { fileName },
      status: unique.length ? 'needs_review' : 'success',
      extractedData: validated.data,
      warnings: unique,
      processingError: null,
      processedAt: deps.now().toISOString(),
    });
  } catch (error: unknown) {
    result = invoiceProcessingResultSchema.parse({
      source: { fileName },
      status: 'failed',
      extractedData: null,
      warnings: [],
      processingError: mapProcessingError(error),
      processedAt: deps.now().toISOString(),
    });
  }

  return result;
}
