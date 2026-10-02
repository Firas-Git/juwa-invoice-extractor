import { Mistral } from '@mistralai/mistralai';
import type { OCRResponse } from '@mistralai/mistralai/models/components';
import { readFile, stat } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { loadConfig } from '../config/environment.js';
import { normalizeOcrError, OcrError, runOcrOperation } from './ocr-error.js';

export const OCR_MODEL = 'mistral-ocr-latest';

export interface OcrDocument {
  sourceFileName: string;
  model: string;
  pages: Array<{ index: number; markdown: string }>;
  combinedMarkdown: string;
  processedAt: string;
  nativeText?: string;
}

// An intentionally small boundary; the adapter below uses actual SDK types.
export interface OcrClient {
  remove?(fileId: string): Promise<void>;
  upload(fileName: string, content: Uint8Array): Promise<string>;
  signedUrl(fileId: string): Promise<string>;
  process(documentUrl: string): Promise<unknown>;
}

export function createMistralClient(
  apiKey: string,
  sdk = new Mistral({ apiKey, retryConfig: { strategy: 'none' } }),
): OcrClient {
  return {
    async remove(fileId) {
      await sdk.files.delete({ fileId });
    },
    async upload(fileName, content) {
      const result = await runOcrOperation('file_upload', () =>
        sdk.files.upload({
          file: { fileName, content },
          purpose: 'ocr',
        }),
      );
      return result.id;
    },
    async signedUrl(fileId) {
      const result = await runOcrOperation('signed_url', () =>
        sdk.files.getSignedUrl({ fileId }),
      );
      return result.url;
    },
    async process(documentUrl): Promise<OCRResponse> {
      return runOcrOperation('ocr_processing', () =>
        sdk.ocr.process({
          model: OCR_MODEL,
          document: { type: 'document_url', documentUrl },
          includeImageBase64: false,
        }),
      );
    },
  };
}

export async function readPdf(filePath: string): Promise<Uint8Array> {
  try {
    const info = await stat(filePath);
    if (!info.isFile() || extname(filePath).toLowerCase() !== '.pdf') {
      throw new OcrError(
        'INVALID_FILE_TYPE',
        'Le fichier fourni doit être un document PDF.',
        false,
      );
    }
    const content = await readFile(filePath);
    if (content.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new OcrError(
        'INVALID_FILE_TYPE',
        'Le fichier ne contient pas un en-tête PDF valide.',
        false,
      );
    }
    return content;
  } catch (error: unknown) {
    if (error instanceof OcrError) throw error;
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error.code === 'ENOENT' || error.code === 'ENOTDIR')
    ) {
      throw new OcrError(
        'FILE_NOT_FOUND',
        'Le fichier PDF demandé est introuvable.',
        false,
      );
    }
    throw new OcrError(
      'FILE_READ_ERROR',
      'Impossible de lire le fichier PDF. Vérifiez les droits d’accès.',
      false,
    );
  }
}

function invalidResponse(): never {
  throw new OcrError(
    'OCR_INVALID_RESPONSE',
    'La réponse OCR reçue est incomplète ou invalide.',
    false,
  );
}

export function parseOcrResponse(
  response: unknown,
  sourceFileName: string,
): OcrDocument {
  if (
    typeof response !== 'object' ||
    response === null ||
    !('model' in response) ||
    typeof response.model !== 'string' ||
    !response.model.trim() ||
    !('pages' in response) ||
    !Array.isArray(response.pages) ||
    response.pages.length === 0
  ) {
    return invalidResponse();
  }
  const pages: OcrDocument['pages'] = [];
  for (const page of response.pages as unknown[]) {
    if (
      typeof page !== 'object' ||
      page === null ||
      !('index' in page) ||
      typeof page.index !== 'number' ||
      !Number.isSafeInteger(page.index) ||
      page.index < 0 ||
      !('markdown' in page) ||
      typeof page.markdown !== 'string'
    ) {
      return invalidResponse();
    }
    pages.push({ index: page.index, markdown: page.markdown });
  }
  pages.sort((a, b) => a.index - b.index);
  if (pages.some((page, index) => page.index !== index))
    return invalidResponse();
  return {
    sourceFileName,
    model: response.model,
    pages,
    combinedMarkdown: pages
      .map((page) => `<!-- Page ${page.index + 1} -->\n\n${page.markdown}`)
      .join('\n\n---\n\n'),
    processedAt: new Date().toISOString(),
  };
}

export function createOcrService(getClient: () => OcrClient) {
  return async function ocrPdf(filePath: string): Promise<OcrDocument> {
    const content = await readPdf(filePath);
    try {
      const client = getClient();
      const fileName = basename(filePath);
      const id = await client.upload(fileName, content);
      if (typeof id !== 'string' || !id.trim()) return invalidResponse();
      try {
        const url = await client.signedUrl(id);
        if (
          typeof url !== 'string' ||
          !URL.canParse(url) ||
          new URL(url).protocol !== 'https:'
        )
          return invalidResponse();
        return parseOcrResponse(await client.process(url), fileName);
      } finally {
        try {
          await client.remove?.(id);
        } catch {
          // Cleanup must not replace successful OCR or its original error.
          // Never log file IDs, signed URLs, or external exception messages.
          console.warn(
            'OCR_REMOTE_CLEANUP_FAILED : suppression distante impossible ; vérifiez le stockage Mistral.',
          );
        }
      }
    } catch (error: unknown) {
      throw normalizeOcrError(error);
    }
  };
}

const primaryOcrPdf = createOcrService(() =>
  createMistralClient(loadConfig().mistralApiKey),
);

export async function ocrPdf(filePath: string): Promise<OcrDocument> {
  const original = await primaryOcrPdf(filePath);
  const { readNativePdfText } = await import('./render-pdf.js');
  return {
    ...original,
    nativeText: await readNativePdfText(await readPdf(filePath)),
  };
}
