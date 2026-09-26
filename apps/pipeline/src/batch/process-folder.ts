import { readdir, mkdir, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import {
  invoiceProcessingResultSchema,
  type InvoiceProcessingResult,
} from '@juwa/shared';
import { BatchError } from './processing-error.js';
import {
  processInvoiceFile,
  type PipelineDependencies,
} from './process-file.js';
export type { PipelineDependencies } from './process-file.js';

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
    results.push(
      await processInvoiceFile(
        join(inputDirectory, fileName),
        fileName,
        dependencies,
      ),
    );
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
