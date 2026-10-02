import { readdir, mkdir, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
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
import { reviewDescriptions } from './description-review.js';
import { BatchError, mapProcessingError } from './processing-error.js';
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

export async function processInvoiceFolder(
  inputDirectory: string,
  outputFile: string,
  dependencies: Partial<PipelineDependencies> = {},
): Promise<InvoiceProcessingResult[]> {
  let fileNames: string[];
  try {
    const entries = await readdir(inputDirectory, { withFileTypes: true });
    fileNames = entries
      .filter(
        (entry) =>
          entry.isFile() && extname(entry.name).toLowerCase() === '.pdf',
      )
      .map((entry) => entry.name)
      .sort();
  } catch {
    throw new BatchError(
      'INVALID_INPUT_DIRECTORY',
      'Le dossier source est introuvable, inaccessible ou invalide.',
    );
  }
  if (extname(outputFile).toLowerCase() === '.pdf') {
    throw new BatchError(
      'OUTPUT_WRITE_ERROR',
      'La sortie JSON ne doit pas remplacer un document PDF.',
    );
  }
  const results: InvoiceProcessingResult[] = [];
  for (const [index, fileName] of fileNames.entries()) {
    dependencies.onProgress?.(index + 1, fileNames.length, fileName);
    const result = await processInvoicePdf(
      join(inputDirectory, fileName),
      fileName,
      dependencies,
    );
    results.push(result);
  }
  const validatedResults = invoiceProcessingResultSchema.array().parse(results);
  try {
    await mkdir(dirname(resolve(outputFile)), { recursive: true });
    await writeFile(
      outputFile,
      JSON.stringify(validatedResults, null, 2) + '\n',
      'utf8',
    );
  } catch {
    throw new BatchError(
      'OUTPUT_WRITE_ERROR',
      'Impossible d’enregistrer le fichier JSON des résultats.',
    );
  }
  return validatedResults;
}

export async function processInvoicePdf(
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
    const reviewed = reviewDescriptions(
      validated.data,
      ocr.combinedMarkdown,
      ocr.nativeText,
    );
    const warnings = [
      ...reviewed.warnings,
      ...buildFieldWarnings(reviewed.invoice),
      ...deps.validateAccounting(reviewed.invoice),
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
      extractedData: reviewed.invoice,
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
