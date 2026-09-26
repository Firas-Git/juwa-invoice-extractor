import { mkdir, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, resolve } from 'node:path';
import { repositoryRoot } from '../config/environment.js';
import { normalizeOcrError, OcrError, type OcrOperation } from './ocr-error.js';
import { ocrPdf, type OcrDocument } from './ocr-service.js';

export function ocrOutputPath(filePath: string, root = repositoryRoot): string {
  return resolve(
    root,
    'results',
    'ocr',
    `${basename(filePath, extname(filePath))}.ocr.json`,
  );
}

export async function runOcrCli(
  args: string[],
  processPdf: (filePath: string) => Promise<OcrDocument> = ocrPdf,
): Promise<void> {
  const filePath = args[0];
  if (args.length !== 1 || !filePath?.trim()) {
    throw new OcrError(
      'INVALID_ARGUMENTS',
      'Usage : npm run ocr -- chemin/vers/facture.pdf',
      false,
    );
  }
  console.log('OCR : validation du PDF et traitement par Mistral…');
  const result = await processPdf(resolve(filePath));
  const outputPath = ocrOutputPath(filePath);
  try {
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, JSON.stringify(result, null, 2) + '\n', 'utf8');
  } catch {
    throw new OcrError(
      'OUTPUT_WRITE_ERROR',
      'Impossible d’enregistrer le résultat OCR.',
      false,
    );
  }
  console.log(
    `OCR terminé : ${result.pages.length} page(s). Résultat : ${outputPath}`,
  );
}

export function reportOcrFailure(error: unknown): void {
  const normalized = normalizeOcrError(error);
  const status =
    normalized.statusCode === undefined
      ? ''
      : ` (HTTP ${normalized.statusCode})`;
  const labels: Record<OcrOperation, string> = {
    file_upload: 'téléversement du PDF',
    signed_url: 'récupération de l’URL sécurisée',
    ocr_processing: 'traitement OCR',
  };
  const operation =
    normalized.operation === undefined
      ? ''
      : ` (étape : ${labels[normalized.operation]})`;
  console.error(
    `Erreur [${normalized.code}]${status}${operation} : ${normalized.message}`,
  );
  process.exitCode = 1;
}
